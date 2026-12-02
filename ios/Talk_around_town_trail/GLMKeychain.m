#import "GLMKeychain.h"
#import <Security/Security.h>

@implementation GLMKeychain

+ (NSMutableDictionary *)baseQueryForService:(NSString *)service account:(NSString *)account {
    return [@{
        (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService: service,
        (__bridge id)kSecAttrAccount: account,
    } mutableCopy];
}

+ (BOOL)setString:(NSString *)value service:(NSString *)service account:(NSString *)account {
    NSData *data = [value dataUsingEncoding:NSUTF8StringEncoding];
    if (!data) return NO;

    // Delete any existing item first — simplest way to handle both "insert" and
    // "update" without juggling SecItemUpdate's different query/attribute split,
    // and safe here since this is always a full-value replace, never a partial patch.
    [self deleteService:service account:account];

    NSMutableDictionary *query = [self baseQueryForService:service account:account];
    query[(__bridge id)kSecValueData] = data;
    query[(__bridge id)kSecAttrAccessible] = (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly;

    OSStatus status = SecItemAdd((__bridge CFDictionaryRef)query, NULL);
    return status == errSecSuccess;
}

+ (nullable NSString *)stringForService:(NSString *)service account:(NSString *)account {
    NSMutableDictionary *query = [self baseQueryForService:service account:account];
    query[(__bridge id)kSecReturnData] = @YES;
    query[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitOne;

    CFTypeRef result = NULL;
    OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &result);
    if (status != errSecSuccess || result == NULL) return nil;

    NSData *data = (__bridge_transfer NSData *)result;
    return [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
}

+ (BOOL)deleteService:(NSString *)service account:(NSString *)account {
    NSDictionary *query = [self baseQueryForService:service account:account];
    OSStatus status = SecItemDelete((__bridge CFDictionaryRef)query);
    return status == errSecSuccess || status == errSecItemNotFound;
}

@end
