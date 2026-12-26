// Only the local workbench and its stdio bridge use this helper. A random
// account per approval lets a late deletion affect only that old approval.
#import <Foundation/Foundation.h>
#import <Security/Security.h>
#include <unistd.h>

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 3 || isatty(STDOUT_FILENO)) return 2;
        NSString *action = [NSString stringWithUTF8String:argv[1]];
        NSString *account = [NSString stringWithUTF8String:argv[2]];
        NSUUID *identifier = [[NSUUID alloc] initWithUUIDString:account];
        if (!identifier || ![identifier.UUIDString.lowercaseString isEqualToString:account]) return 2;
        // Use the current user's local file-based keychain. No synchronizable
        // items, broad trust lists, shell interpolation, or password arguments.
        NSMutableDictionary *query = [@{
            (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
            (__bridge id)kSecAttrService: @"com.niuma.compass.local.praxis.v1",
            (__bridge id)kSecAttrAccount: account
        } mutableCopy];
        if ([action isEqualToString:@"add"]) {
            NSData *secret = [[NSFileHandle fileHandleWithStandardInput] readDataOfLength:33];
            if (secret.length != 32) return 2;
            query[(__bridge id)kSecAttrLabel] = @"牛马罗盘 · 开物只读授权";
            query[(__bridge id)kSecValueData] = secret;
            return SecItemAdd((__bridge CFDictionaryRef)query, NULL) == errSecSuccess ? 0 : 1;
        }
        if ([action isEqualToString:@"remove"]) {
            OSStatus status = SecItemDelete((__bridge CFDictionaryRef)query);
            return status == errSecSuccess || status == errSecItemNotFound ? 0 : 1;
        }
        if (![action isEqualToString:@"read"]) return 2;
        query[(__bridge id)kSecReturnData] = @YES;
        query[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitOne;
        CFTypeRef result = NULL;
        OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &result);
        NSData *secret = CFBridgingRelease(result);
        if (status != errSecSuccess || ![secret isKindOfClass:NSData.class] || secret.length != 32) return 1;
        [[NSFileHandle fileHandleWithStandardOutput] writeData:secret];
        return 0;
    }
}
