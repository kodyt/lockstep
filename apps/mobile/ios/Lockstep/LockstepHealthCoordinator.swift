import Foundation
import HealthKit

extension Notification.Name {
  static let lockstepStateChanged = Notification.Name("LockstepStateChanged")
}

final class LockstepHealthCoordinator {
  static let shared = LockstepHealthCoordinator()

  private let healthStore = HKHealthStore()
  private var observerQuery: HKObserverQuery?

  private var stepType: HKQuantityType? {
    HKObjectType.quantityType(forIdentifier: .stepCount)
  }

  private init() {}

  func requestAuthorization(completion: @escaping (Result<Int, Error>) -> Void) {
    guard HKHealthStore.isHealthDataAvailable(), let stepType else {
      completion(.failure(LockstepHealthError.unavailable))
      return
    }

    healthStore.requestAuthorization(toShare: [], read: [stepType]) { [weak self] success, error in
      if let error {
        completion(.failure(error))
        return
      }
      guard success else {
        completion(.failure(LockstepHealthError.authorizationNotGranted))
        return
      }

      self?.startObserving()
      self?.refreshSteps(completion: completion)
    }
  }

  // Authorization completion does not reveal whether read access was granted.
  // Read only stepCount; empty results are deliberately not uploaded as zero.
  func requestStepReadAccess(completion: @escaping (Result<Void, Error>) -> Void) {
    guard HKHealthStore.isHealthDataAvailable(), let stepType else {
      completion(.failure(LockstepHealthError.unavailable))
      return
    }
    healthStore.requestAuthorization(toShare: [], read: [stepType]) { success, error in
      if let error { completion(.failure(error)); return }
      guard success else {
        completion(.failure(LockstepHealthError.authorizationNotGranted))
        return
      }
      completion(.success(()))
    }
  }

  func dailyStepTotals(completion: @escaping (Result<[String: Any], Error>) -> Void) {
    guard HKHealthStore.isHealthDataAvailable(), let stepType else {
      completion(.failure(LockstepHealthError.unavailable))
      return
    }
    // Freeze the local timezone for the complete query, including DST days.
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone.current
    let now = Date()
    let today = calendar.startOfDay(for: now)
    guard let start = calendar.date(byAdding: .day, value: -6, to: today) else {
      completion(.failure(LockstepHealthError.unavailable))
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
        completion(.failure(LockstepHealthError.unavailable))
        return
      }
      var rows: [[String: Any]] = []
      collection.enumerateStatistics(from: start, to: now) { statistics, _ in
        guard let total = statistics.sumQuantity()?.doubleValue(for: .count()),
              total.isFinite, total >= 0, total <= Double(Int32.max) else { return }
        rows.append(["date": formatter.string(from: statistics.startDate), "steps": Int(total)])
      }
      if let current = rows.first(where: { $0["date"] as? String == todayKey }),
         let steps = current["steps"] as? Int {
        LockstepSharedState.updateSteps(steps)
        DispatchQueue.main.async {
          NotificationCenter.default.post(name: .lockstepStateChanged, object: nil)
        }
      }
      completion(.success(["today": todayKey, "entries": rows]))
    }
    healthStore.execute(query)
  }

  func startObserving() {
    guard HKHealthStore.isHealthDataAvailable(), let stepType, observerQuery == nil else { return }

    let query = HKObserverQuery(sampleType: stepType, predicate: nil) { [weak self] _, completion, error in
      guard error == nil else {
        completion()
        return
      }

      self?.refreshSteps { _ in completion() }
    }

    observerQuery = query
    healthStore.execute(query)
    healthStore.enableBackgroundDelivery(for: stepType, frequency: .immediate) { _, _ in }
    refreshSteps { _ in }
  }

  func refreshSteps(completion: @escaping (Result<Int, Error>) -> Void) {
    guard HKHealthStore.isHealthDataAvailable(), let stepType else {
      completion(.failure(LockstepHealthError.unavailable))
      return
    }

    let calendar = Calendar.current
    let startOfDay = calendar.startOfDay(for: Date())
    let datePredicate = HKQuery.predicateForSamples(
      withStart: startOfDay,
      end: Date(),
      options: [.strictStartDate]
    )
    let notUserEntered = NSPredicate(
      format: "metadata.%K != YES",
      HKMetadataKeyWasUserEntered
    )
    let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [datePredicate, notUserEntered])

    let query = HKStatisticsQuery(
      quantityType: stepType,
      quantitySamplePredicate: predicate,
      options: .cumulativeSum
    ) { _, statistics, error in
      if let error {
        completion(.failure(error))
        return
      }

      let steps = Int(statistics?.sumQuantity()?.doubleValue(for: .count()) ?? 0)
      LockstepSharedState.updateSteps(steps)
      DispatchQueue.main.async {
        NotificationCenter.default.post(name: .lockstepStateChanged, object: nil)
      }
      completion(.success(steps))
    }

    healthStore.execute(query)
  }
}

private enum LockstepHealthError: LocalizedError {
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
