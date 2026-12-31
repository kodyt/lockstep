import Foundation
import React

@objc(LockstepHealth)
final class LockstepMVPHealthModule: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(requestHealthAuthorization:rejecter:)
  func requestHealthAuthorization(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    LockstepMVPHealthCoordinator.shared.requestStepReadAccess { result in
      DispatchQueue.main.async {
        switch result {
        case .success: resolve(true)
        case .failure(let error): reject("HEALTH_AUTHORIZATION_FAILED", error.localizedDescription, error)
        }
      }
    }
  }

  @objc(getDailyStepTotals:rejecter:)
  func getDailyStepTotals(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    LockstepMVPHealthCoordinator.shared.dailyStepTotals { result in
      DispatchQueue.main.async {
        switch result {
        case .success(let totals): resolve(totals)
        case .failure(let error): reject("HEALTH_REFRESH_FAILED", error.localizedDescription, error)
        }
      }
    }
  }
}
