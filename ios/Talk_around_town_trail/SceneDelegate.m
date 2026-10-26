#import "SceneDelegate.h"
#import "AppDelegate.h"

// Adopting UIScene keeps the already-built AppDelegate (Firebase, Google Maps,
// GeofenceLocationManager, notification auth, and the RN root window) exactly as
// it was — this delegate only attaches that existing window to the connecting
// scene and re-plays the scene-level lifecycle/URL/activity events through the
// same AppDelegate/Expo subscriber selectors that UIKit used to call directly
// pre-scenes, so deep links, Expo Linking, and geofencing stay wired up.
@implementation SceneDelegate

- (void)scene:(UIScene *)scene
    willConnectToSession:(UISceneSession *)session
                 options:(UISceneConnectionOptions *)connectionOptions API_AVAILABLE(ios(13.0))
{
  AppDelegate *appDelegate = (AppDelegate *)UIApplication.sharedApplication.delegate;

  if ([scene isKindOfClass:[UIWindowScene class]] && appDelegate.window) {
    appDelegate.window.windowScene = (UIWindowScene *)scene;
    [appDelegate.window makeKeyAndVisible];
  }

  if (connectionOptions.URLContexts.count > 0) {
    [self scene:scene openURLContexts:connectionOptions.URLContexts];
  }
  for (NSUserActivity *activity in connectionOptions.userActivities) {
    [self scene:scene continueUserActivity:activity];
  }
}

- (void)sceneDidBecomeActive:(UIScene *)scene API_AVAILABLE(ios(13.0))
{
  AppDelegate *appDelegate = (AppDelegate *)UIApplication.sharedApplication.delegate;
  [appDelegate applicationDidBecomeActive:UIApplication.sharedApplication];
}

- (void)scene:(UIScene *)scene openURLContexts:(NSSet<UIOpenURLContext *> *)URLContexts API_AVAILABLE(ios(13.0))
{
  id<UIApplicationDelegate> appDelegate = UIApplication.sharedApplication.delegate;
  if (![appDelegate respondsToSelector:@selector(application:openURL:options:)]) {
    return;
  }

  for (UIOpenURLContext *context in URLContexts) {
    NSMutableDictionary<UIApplicationOpenURLOptionsKey, id> *options = [NSMutableDictionary dictionary];
    if (context.options.sourceApplication) {
      options[UIApplicationOpenURLOptionsSourceApplicationKey] = context.options.sourceApplication;
    }
    if (context.options.annotation) {
      options[UIApplicationOpenURLOptionsAnnotationKey] = context.options.annotation;
    }
    options[UIApplicationOpenURLOptionsOpenInPlaceKey] = @(context.options.openInPlace);

    [appDelegate application:UIApplication.sharedApplication openURL:context.URL options:options];
  }
}

- (void)scene:(UIScene *)scene continueUserActivity:(NSUserActivity *)userActivity API_AVAILABLE(ios(13.0))
{
  id<UIApplicationDelegate> appDelegate = UIApplication.sharedApplication.delegate;
  if (![appDelegate respondsToSelector:@selector(application:continueUserActivity:restorationHandler:)]) {
    return;
  }

  [appDelegate application:UIApplication.sharedApplication
      continueUserActivity:userActivity
         restorationHandler:^(NSArray<id<UIUserActivityRestoring>> *_Nullable restorableObjects) {}];
}

@end
