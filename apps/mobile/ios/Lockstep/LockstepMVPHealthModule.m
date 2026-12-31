#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(LockstepHealth, NSObject)
RCT_EXTERN_METHOD(requestHealthAuthorization:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(getDailyStepTotals:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
@end
