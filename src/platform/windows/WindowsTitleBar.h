#pragma once

class QQmlApplicationEngine;

/** Attaches the native window frame to the QML window once it exists. */
void installWindowsTitleBar(QQmlApplicationEngine &engine);
