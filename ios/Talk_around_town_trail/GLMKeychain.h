#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/**
 * Minimal Keychain string-value helper shared by LocationStore (saved-location
 * records) and GeofenceLocationManager (auth token).
 *
 * All items are stored with kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly:
 *   - "AfterFirstUnlock" (not "WhenUnlocked") so a region-enter callback that fires
 *     while the device is locked but has been unlocked at least once since boot
 *     can still read it — required for background geofence delivery.
 *   - "ThisDeviceOnly" so the item is excluded from iCloud Keychain sync and, on a
 *     backup restored to a *different* device, cannot be decrypted there — the
 *     IRB privacy requirement that coordinates never leave this device via backup.
 *     (A same-device restore, e.g. after erasing and restoring the same iPhone,
 *     can still read it, which is the same "same-device only" continuity the
 *     Android encrypted store provides.)
 */
@interface GLMKeychain : NSObject

+ (BOOL)setString:(NSString *)value service:(NSString *)service account:(NSString *)account;
+ (nullable NSString *)stringForService:(NSString *)service account:(NSString *)account;
+ (BOOL)deleteService:(NSString *)service account:(NSString *)account;

@end

NS_ASSUME_NONNULL_END
