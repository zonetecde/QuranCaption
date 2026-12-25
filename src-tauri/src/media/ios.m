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

/// Maintient les pistes de la prévisualisation à l'heure du curseur, même après un saut.
bool qc_play_audio(const char *json) {
    @autoreleasepool {
        static NSMutableDictionary<NSString *, AVAudioPlayer *> *players;
        if (!players) players = [NSMutableDictionary dictionary];
        NSData *data = [NSData dataWithBytes:json length:strlen(json)];
        NSArray *clips = [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
        if (clips.count && !players.count) {
            AVAudioSession *session = AVAudioSession.sharedInstance;
            [session setCategory:AVAudioSessionCategoryPlayback error:NULL];
            [session setActive:YES error:NULL];
        }
        NSMutableSet *inactive = [NSMutableSet setWithArray:players.allKeys];
        BOOL success = YES;
        for (NSDictionary *clip in clips) {
            if (![clip isKindOfClass:NSDictionary.class] || ![clip[@"path"] isKindOfClass:NSString.class] ||
                ![clip[@"id"] isKindOfClass:NSString.class]) return false;
            NSString *key = clip[@"id"];
            NSURL *url = [NSURL fileURLWithPath:clip[@"path"]];
            AVAudioPlayer *player = players[key];
            if (![url isEqual:player.url]) {
                [player stop];
                player = [[AVAudioPlayer alloc] initWithContentsOfURL:url error:NULL];
                if (!player) { success = NO; continue; }
                player.enableRate = YES;
                players[key] = player;
            }
            [inactive removeObject:key];
            double position = [clip[@"offset"] doubleValue];
            if (!player.playing || fabs(player.currentTime - position) > 0.12)
                player.currentTime = position;
            player.volume = [clip[@"volume"] floatValue];
            player.rate = [clip[@"rate"] floatValue];
            if (!player.playing && ![player play]) success = NO;
        }
        for (NSString *key in inactive) {
            [players[key] stop];
            [players removeObjectForKey:key];
        }
        if (!players.count) [AVAudioSession.sharedInstance setActive:NO error:NULL];
        return success;
    }
}

/// Assemble les pistes conservées avec la vidéo sans dépendre des autorisations micro de WebKit.
bool qc_mix_audio(const char *source, const char *destination, const char *json,
                  int64_t durationMs, int32_t fps, int32_t denominator) {
    @autoreleasepool {
        AVMutableComposition *mix = [AVMutableComposition composition];
        AVAsset *video = [AVAsset assetWithURL:[NSURL fileURLWithPath:[NSString stringWithUTF8String:source]]];
        AVAssetTrack *picture = [video tracksWithMediaType:AVMediaTypeVideo].firstObject;
        if (!picture) return false;
        AVMutableCompositionTrack *track = [mix addMutableTrackWithMediaType:AVMediaTypeVideo
            preferredTrackID:kCMPersistentTrackID_Invalid];
        if (![track insertTimeRange:picture.timeRange ofTrack:picture atTime:kCMTimeZero error:NULL]) return false;
        if (durationMs <= 0 || fps <= 0 || denominator <= 0) return false;
        CMTime duration = CMTimeMake(durationMs, 1000);
        CMTime frame = CMTimeMake(denominator, fps);
        // WebKit peut finir avant la dernière image. Prolonger seulement cette image pour
        // conserver la synchronisation avec les mots tout au long de la récitation.
        if (CMTimeCompare(track.timeRange.duration, duration) < 0) {
            CMTime tail = CMTimeMinimum(frame, track.timeRange.duration);
            CMTime start = CMTimeSubtract(track.timeRange.duration, tail);
            [track scaleTimeRange:CMTimeRangeMake(start, tail) toDuration:CMTimeSubtract(duration, start)];
        }
        AVMutableVideoComposition *composition = [AVMutableVideoComposition videoComposition];
        composition.renderSize = picture.naturalSize;
        composition.frameDuration = frame;
        AVMutableVideoCompositionInstruction *instruction =
            [AVMutableVideoCompositionInstruction videoCompositionInstruction];
        instruction.timeRange = CMTimeRangeMake(kCMTimeZero, duration);
        instruction.layerInstructions = @[
            [AVMutableVideoCompositionLayerInstruction videoCompositionLayerInstructionWithAssetTrack:track]
        ];
        composition.instructions = @[instruction];
        NSData *data = [NSData dataWithBytes:json length:strlen(json)];
        NSArray *clips = [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
        NSMutableArray *levels = [NSMutableArray array];
        for (NSDictionary *clip in clips) {
            if (![clip isKindOfClass:NSDictionary.class] || ![clip[@"path"] isKindOfClass:NSString.class]) return false;
            AVAsset *asset = [AVAsset assetWithURL:[NSURL fileURLWithPath:clip[@"path"]]];
            AVAssetTrack *sound = [asset tracksWithMediaType:AVMediaTypeAudio].firstObject;
            if (!sound) return false;
            AVMutableCompositionTrack *audio = [mix addMutableTrackWithMediaType:AVMediaTypeAudio
                preferredTrackID:kCMPersistentTrackID_Invalid];
            CMTime start = CMTimeMakeWithSeconds([clip[@"start"] doubleValue], 48000);
            CMTime offset = CMTimeMakeWithSeconds([clip[@"offset"] doubleValue], 48000);
            CMTime duration = CMTimeMakeWithSeconds([clip[@"duration"] doubleValue], 48000);
            duration = CMTimeMinimum(duration, CMTimeSubtract(CMTimeRangeGetEnd(sound.timeRange), offset));
            if (![audio insertTimeRange:CMTimeRangeMake(offset, duration) ofTrack:sound atTime:start error:NULL])
                return false;
            AVMutableAudioMixInputParameters *level = [AVMutableAudioMixInputParameters audioMixInputParametersWithTrack:audio];
            [level setVolume:[clip[@"volume"] floatValue] atTime:start];
            [levels addObject:level];
        }
        AVMutableAudioMix *volume = [AVMutableAudioMix audioMix];
        volume.inputParameters = levels;
        AVAssetExportSession *session = [[AVAssetExportSession alloc] initWithAsset:mix
            presetName:AVAssetExportPresetHighestQuality];
        if (!session) return false;
        session.videoComposition = composition;
        session.timeRange = instruction.timeRange;
        if (levels.count) session.audioMix = volume;
        session.outputFileType = AVFileTypeMPEG4;
        session.outputURL = [NSURL fileURLWithPath:[NSString stringWithUTF8String:destination]];
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        [session exportAsynchronouslyWithCompletionHandler:^{ dispatch_semaphore_signal(done); }];
        dispatch_semaphore_wait(done, DISPATCH_TIME_FOREVER);
        return session.status == AVAssetExportSessionStatusCompleted;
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
