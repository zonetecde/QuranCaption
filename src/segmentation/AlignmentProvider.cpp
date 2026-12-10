#include "segmentation/AlignmentProvider.h"
#include "segmentation/cloud/CloudAligner.h"
#if defined(Q_OS_ANDROID) && defined(QC_ANDROID_ALIGNER)
#include "segmentation/android/AndroidAligner.h"
#elif !defined(Q_OS_ANDROID) && !defined(Q_OS_IOS)
#include "segmentation/local/LocalAligner.h"
#endif

bool AlignmentProvider::localAvailable()
{
#if (defined(Q_OS_ANDROID) && !defined(QC_ANDROID_ALIGNER)) || defined(Q_OS_IOS)
    return false;
#else
    return true;
#endif
}

AlignmentProvider *AlignmentProvider::create(bool local, const AlignmentSettings &settings, QObject *parent)
{
    if (!local)
        return new CloudAligner(settings, parent);
#if defined(Q_OS_ANDROID) && defined(QC_ANDROID_ALIGNER)
    return new AndroidAligner(parent);
#elif !defined(Q_OS_ANDROID) && !defined(Q_OS_IOS)
    return new LocalAligner(parent);
#else
    return nullptr;
#endif
}
