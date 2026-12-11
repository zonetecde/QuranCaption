#include "HlsMux.h"
#include <QCoreApplication>
#include <QDeadlineTimer>
#import <AVFoundation/AVFoundation.h>

namespace {
/** Adds one locally downloaded track to a passthrough composition. */
bool appendTrack(AVMutableComposition *composition, const QString &file, AVMediaType type)
{
    NSURL *url = [NSURL fileURLWithPath:file.toNSString()];
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:nil];
    AVAssetTrack *source = [asset tracksWithMediaType:type].firstObject;
    if (!source || !CMTIMERANGE_IS_VALID(source.timeRange))
        return false;
    AVMutableCompositionTrack *destination = [composition addMutableTrackWithMediaType:type
                                                                      preferredTrackID:kCMPersistentTrackID_Invalid];
    destination.preferredTransform = source.preferredTransform;
    return [destination insertTimeRange:source.timeRange ofTrack:source atTime:source.timeRange.start error:nullptr];
}
}

QString muxHlsTracks(const QString &video, const QString &audio, const QString &output, const std::atomic_bool &cancelled)
{
    @autoreleasepool {
        const auto error = qtTrId("visual.hlsMux");
        AVMutableComposition *composition = [AVMutableComposition composition];
        if (!appendTrack(composition, video, AVMediaTypeVideo) || !appendTrack(composition, audio, AVMediaTypeAudio))
            return error;
        AVAssetExportSession *writer = [[AVAssetExportSession alloc] initWithAsset:composition
                                                                         presetName:AVAssetExportPresetPassthrough];
        if (![writer.supportedFileTypes containsObject:AVFileTypeMPEG4])
            return error;
        writer.outputFileType = AVFileTypeMPEG4;
        writer.outputURL = [NSURL fileURLWithPath:output.toNSString()];
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        [writer exportAsynchronouslyWithCompletionHandler:^{ dispatch_semaphore_signal(done); }];
        QDeadlineTimer deadline(120000);
        while (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 100 * NSEC_PER_MSEC))) {
            if (cancelled || deadline.hasExpired()) {
                [writer cancelExport];
                return error;
            }
        }
        return writer.status == AVAssetExportSessionStatusCompleted ? QString{} : error;
    }
}
