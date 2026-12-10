#pragma once

#include "segmentation/AlignmentProvider.h"
#include <atomic>
#include <memory>

/** Runs the packaged native engine on a private worker with verified, on-demand model data. */
class AndroidAligner final : public AlignmentProvider
{
public:
    using AlignmentProvider::AlignmentProvider;
    /** Discards outstanding work when the owning job is released. */
    ~AndroidAligner() override;
    /** Starts a local alignment of the rendered timeline file. */
    void start(const QString &wavPath) override;
    /** Aborts downloads and invalidates results from an in-flight native inference. */
    void cancel() override;

private:
    std::shared_ptr<std::atomic_bool> m_canceled;
};
