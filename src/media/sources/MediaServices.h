#pragma once

#include <QVariantMap>
class ProjectStore;
class UserSettings;

/** Builds the shared catalogues and project-aware transfer coordinator for the editor. */
QVariantMap mediaServices(ProjectStore &projects, UserSettings &settings, QObject *parent);
