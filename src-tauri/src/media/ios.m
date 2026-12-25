#import <AVFoundation/AVFoundation.h>

/// Inspecte les pistes locales dans le bac à sable iOS sans lancer de sous-processus.
char *qc_probe(const char *path) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
        AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:nil];
        double duration = CMTimeGetSeconds(asset.duration);
        if (!isfinite(duration)) return NULL;
        NSMutableArray *streams = [NSMutableArray array];
        for (AVMediaType type in @[AVMediaTypeVideo, AVMediaTypeAudio]) {
            for (AVAssetTrack *track in [asset tracksWithMediaType:type]) {
                CGSize size = CGSizeApplyAffineTransform(track.naturalSize, track.preferredTransform);
                [streams addObject:@{
                    @"codec_type": [type isEqual:AVMediaTypeVideo] ? @"video" : @"audio",
                    @"width": @(lround(fabs(size.width))), @"height": @(lround(fabs(size.height))),
                    @"start_time": @(CMTimeGetSeconds(track.timeRange.start)).stringValue,
                    @"duration": @(CMTimeGetSeconds(track.timeRange.duration)).stringValue
                }];
            }
        }
        NSDictionary *info = @{@"streams": streams, @"format": @{
            @"start_time": @"0", @"duration": @(duration).stringValue
        }};
        NSData *data = [NSJSONSerialization dataWithJSONObject:info options:0 error:NULL];
        if (!data) return NULL;
        return strdup([[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding].UTF8String);
    }
}
