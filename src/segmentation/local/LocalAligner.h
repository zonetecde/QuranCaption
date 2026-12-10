#pragma once

#include "segmentation/AlignmentProvider.h"
#include <QThread>
#include <memory>

/** Runs QuranReciteToText by AbdAllah Muhammed in an on-demand desktop environment. */
class LocalAligner final : public AlignmentProvider
{
public:
    using AlignmentProvider::AlignmentProvider;
    /** Stops any ongoing installation or transcription before releasing the worker. */
    ~LocalAligner() override;
    /** Submits the local WAV without sending its contents to a server. */
    void start(const QString &wavPath) override;
    /** Interrupts the current worker and discards its pending notifications. */
    void cancel() override;

private:
    std::unique_ptr<QThread> m_worker;
    quint64 m_generation = 0;
};
