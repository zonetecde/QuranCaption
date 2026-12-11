#include "MediaServices.h"
#include "MediaAcquisition.h"
#include "MediaCredentials.h"
#include "recitations/RecitationLibrary.h"
#include "visual/VisualLibrary.h"
#include "ui/project/ProjectStore.h"
#if !defined(Q_OS_ANDROID) && !defined(Q_OS_IOS)
#include "link/LinkDownloader.h"
#endif

QVariantMap mediaServices(ProjectStore &projects, UserSettings &settings, QObject *parent)
{
    auto *transfer = new MediaAcquisition(projects, parent);
    QVariantMap services{{"transfer", QVariant::fromValue(transfer)},
                         {"visual", QVariant::fromValue(new VisualLibrary(&settings, parent))},
                         {"recitations", QVariant::fromValue(new RecitationLibrary(parent))},
                         {"credentials", QVariant::fromValue(new MediaCredentials(settings, parent))}};
#if !defined(Q_OS_ANDROID) && !defined(Q_OS_IOS)
    auto *link = new LinkDownloader(parent);
    services.insert("link", QVariant::fromValue(link));
    QObject::connect(&projects, &ProjectStore::currentProjectChanged, link, [&projects, link] {
        if (link->busy() && link->property("projectId") != projects.currentProject().value("id"))
            link->cancel();
    });
    QObject::connect(link, &LinkDownloader::ready, transfer, &MediaAcquisition::acceptFile);
#endif
    return services;
}
