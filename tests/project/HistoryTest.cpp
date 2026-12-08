#include "EditSessionTest.h"

#include "project/session/EditSession.h"
#include "ui/project/ProjectStore.h"

#include <QTemporaryDir>
#include <QtTest>

void EditSessionTest::rejectsStaleSnapshotsBeforePublishing()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    EditSession session(directory.path());
    QVERIFY(session.createProject("First", "captionVideo", "square", "notSet"));
    auto stale = session.currentProject();
    auto current = stale;
    current["title"] = "New title";
    QVERIFY(session.commitEdit(current));
    const auto committed = session.currentProject();

    QSignalSpy changes(&session, &EditSession::currentProjectChanged);
    stale["title"] = "Stale edit";
    QVERIFY(!session.commitEdit(stale));
    QCOMPARE(changes.size(), 0);
    QCOMPARE(session.currentProject(), committed);
    QCOMPARE(session.currentProject().value("revision").toLongLong(), 1);
    QString error;
    QCOMPARE(session.repository().load(committed.value("id").toString(), error), committed);
    QVERIFY(session.restoreHistory(false));
    QCOMPARE(session.currentProject().value("revision").toLongLong(), 2);
}

void EditSessionTest::keepsIndependentHistory()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("First", "captionVideo", "square", "notSet"));
    const auto firstId = store.currentProject().value("id").toString();
    QVERIFY(store.saveMarker({}, 100000, "First project"));
    QVERIFY(store.createProject("Second", "captionVideo", "square", "notSet"));
    const auto secondId = store.currentProject().value("id").toString();
    QVERIFY(!store.canUndo());
    QVERIFY(store.saveMarker({}, 200000, "Second project"));

    QVERIFY(store.openProject(firstId));
    QVERIFY(store.canUndo());
    QVERIFY(store.undo());
    QVERIFY(store.canRedo());
    QVERIFY(store.saveMarker({}, 300000, "New branch"));
    QVERIFY(!store.canRedo());
    QCOMPARE(store.currentProject().value("revision").toLongLong(), 3);

    QVERIFY(store.openProject(secondId));
    QCOMPARE(store.currentProject().value("revision").toLongLong(), 1);
    QVERIFY(store.undo());
    QVERIFY(store.currentProject().value("markers").toList().isEmpty());
    QCOMPARE(store.currentProject().value("revision").toLongLong(), 2);
}
