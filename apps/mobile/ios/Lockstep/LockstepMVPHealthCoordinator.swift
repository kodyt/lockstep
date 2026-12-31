import Foundation
import HealthKit

// Read-only foreground HealthKit access. No Screen Time, App Groups or background delivery.
final class LockstepMVPHealthCoordinator {
  static let shared = LockstepMVPHealthCoordinator()
  private let healthStore = HKHealthStore()
  private var stepType: HKQuantityType? { HKObjectType.quantityType(forIdentifier: .stepCount) }
  private init() {}

  func requestStepReadAccess(completion: @escaping (Result<Void, Error>) -> Void) {
    guard HKHealthStore.isHealthDataAvailable(), let stepType else {
      completion(.failure(LockstepMVPHealthError.unavailable))
      return
    }
    healthStore.requestAuthorization(toShare: [], read: [stepType]) { success, error in
      if let error { completion(.failure(error)); return }
      guard success else {
        completion(.failure(LockstepMVPHealthError.authorizationNotGranted))
        return
      }
      completion(.success(()))
    }
  }

  func dailyStepTotals(completion: @escaping (Result<[String: Any], Error>) -> Void) {
    guard HKHealthStore.isHealthDataAvailable(), let stepType else {
      completion(.failure(LockstepMVPHealthError.unavailable))
      return
    }
    // Freeze the local timezone for the complete query, including DST days.
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone.current
    let now = Date()
    let today = calendar.startOfDay(for: now)
    guard let start = calendar.date(byAdding: .day, value: -6, to: today) else {
      completion(.failure(LockstepMVPHealthError.unavailable))
      return
    }
    let formatter = DateFormatter()
    formatter.calendar = calendar
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = calendar.timeZone
    formatter.dateFormat = "yyyy-MM-dd"
    let todayKey = formatter.string(from: today)
    let dates = HKQuery.predicateForSamples(withStart: start, end: now, options: [])
    let automaticSteps = NSPredicate(format: "metadata.%K != YES", HKMetadataKeyWasUserEntered)
    let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [dates, automaticSteps])
    let query = HKStatisticsCollectionQuery(
      quantityType: stepType,
      quantitySamplePredicate: predicate,
      options: .cumulativeSum,
      anchorDate: today,
      intervalComponents: DateComponents(day: 1)
    )
    query.initialResultsHandler = { _, collection, error in
      if let error {
        if (error as NSError).domain == HKErrorDomain && (error as NSError).code == HKError.Code.errorNoData.rawValue {
          completion(.success(["today": todayKey, "entries": []]))
        } else {
          completion(.failure(error))
        }
        return
      }
      guard let collection else {
        completion(.failure(LockstepMVPHealthError.unavailable))
        return
      }
      var rows: [[String: Any]] = []
      collection.enumerateStatistics(from: start, to: now) { statistics, _ in
        guard let total = statistics.sumQuantity()?.doubleValue(for: .count()),
              total.isFinite, total >= 0, total <= Double(Int32.max) else { return }
        rows.append(["date": formatter.string(from: statistics.startDate), "steps": Int(total)])
      }
      completion(.success(["today": todayKey, "entries": rows]))
    }
    healthStore.execute(query)
  }

}

private enum LockstepMVPHealthError: LocalizedError {
  case authorizationNotGranted
  case unavailable

  var errorDescription: String? {
    switch self {
    case .authorizationNotGranted:
      return "Health access was not granted."
    case .unavailable:
      return "HealthKit is not available on this device."
    }
  }
}
