#import <AVFoundation/AVFoundation.h>
#import <UIKit/UIKit.h>

/// Retourne une image à l'instant demandé lorsque WebKit n'ouvre pas le fichier.
void *qc_frame(const char *source, int64_t ms, uint32_t size, size_t *length) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:source]];
        AVAssetImageGenerator *generator = [AVAssetImageGenerator assetImageGeneratorWithAsset:[AVAsset assetWithURL:url]];
        generator.appliesPreferredTrackTransform = YES;
        generator.maximumSize = CGSizeMake(size, size);
        generator.requestedTimeToleranceBefore = kCMTimeZero;
        generator.requestedTimeToleranceAfter = kCMTimeZero;
        CGImageRef frame = [generator copyCGImageAtTime:CMTimeMake(ms, 1000) actualTime:NULL error:NULL];
        if (!frame) return NULL;
        NSData *data = UIImageJPEGRepresentation([UIImage imageWithCGImage:frame], 0.96);
        CGImageRelease(frame);
        if (!data.length) return NULL;
        *length = data.length;
        void *copy = malloc(data.length);
        if (copy) [data getBytes:copy length:data.length];
        return copy;
    }
}

/// Échantillonne une image orientée à la taille de la piste, sans ouvrir de lecteur.
bool qc_thumbnail(const char *source, const char *destination, int64_t ms, uint32_t width, uint32_t height) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:source]];
        AVAssetImageGenerator *generator = [AVAssetImageGenerator assetImageGeneratorWithAsset:[AVAsset assetWithURL:url]];
        generator.appliesPreferredTrackTransform = YES;
        generator.maximumSize = CGSizeMake(width, height);
        CGImageRef frame = [generator copyCGImageAtTime:CMTimeMake(ms, 1000) actualTime:NULL error:NULL];
        if (!frame) return false;
        NSData *jpeg = UIImageJPEGRepresentation([UIImage imageWithCGImage:frame], 0.8);
        CGImageRelease(frame);
        return [jpeg writeToFile:[NSString stringWithUTF8String:destination] atomically:YES];
    }
}

/// Agrège les échantillons par tranches de 10 ms pour la forme d'onde de la timeline.
float *qc_peaks(const char *source, size_t *count) {
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:source]];
        AVAsset *asset = [AVAsset assetWithURL:url];
        AVAssetTrack *track = [asset tracksWithMediaType:AVMediaTypeAudio].firstObject;
        if (!track) return NULL;
        AVAssetReader *reader = [AVAssetReader assetReaderWithAsset:asset error:NULL];
        AVAssetReaderTrackOutput *output = [AVAssetReaderTrackOutput assetReaderTrackOutputWithTrack:track
            outputSettings:@{AVFormatIDKey: @(kAudioFormatLinearPCM), AVLinearPCMBitDepthKey: @16,
                AVLinearPCMIsFloatKey: @NO, AVLinearPCMIsNonInterleaved: @NO, AVLinearPCMIsBigEndianKey: @NO}];
        if (![reader canAddOutput:output]) return NULL;
        [reader addOutput:output];
        if (![reader startReading]) return NULL;
        NSMutableData *peaks = [NSMutableData data];
        size_t samples = 0;
        float peak = 0;
        CMSampleBufferRef buffer;
        while ((buffer = [output copyNextSampleBuffer])) {
            const AudioStreamBasicDescription *format =
                CMAudioFormatDescriptionGetStreamBasicDescription(CMSampleBufferGetFormatDescription(buffer));
            CMBlockBufferRef block = CMSampleBufferGetDataBuffer(buffer);
            if (!format || !block) { CFRelease(buffer); return NULL; }
            size_t step = MAX(1, lround(format->mSampleRate / 100)) * format->mChannelsPerFrame;
            size_t length = CMBlockBufferGetDataLength(block);
            int16_t *pcm = malloc(length);
            if (!pcm || CMBlockBufferCopyDataBytes(block, 0, length, pcm) != noErr) {
                free(pcm);
                CFRelease(buffer);
                return NULL;
            }
            for (size_t i = 0; i < length / sizeof(int16_t); i++) {
                peak = fmaxf(peak, fabsf(pcm[i] / 32768.f));
                if (++samples >= step) {
                    [peaks appendBytes:&peak length:sizeof(peak)];
                    samples = 0;
                    peak = 0;
                }
            }
            free(pcm);
            CFRelease(buffer);
        }
        if (reader.status != AVAssetReaderStatusCompleted) return NULL;
        if (samples) [peaks appendBytes:&peak length:sizeof(peak)];
        *count = peaks.length / sizeof(float);
        float *result = malloc(peaks.length);
        if (result) [peaks getBytes:result length:peaks.length];
        return result;
    }
}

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
