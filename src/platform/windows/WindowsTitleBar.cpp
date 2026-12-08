#include "WindowsTitleBar.h"

#include <QCoreApplication>
#include <QQmlApplicationEngine>
#include <QWindow>

#include <QAbstractNativeEventFilter>
#include <qt_windows.h>
#include <windowsx.h>

class WindowsTitleBar final : public QAbstractNativeEventFilter
{
public:
    /** Receives the native frame messages before the Windows platform plugin. */
    WindowsTitleBar()
    {
        QCoreApplication::instance()->installNativeEventFilter(this);
    }

    /** Recalculates the main window frame once Qt has created its native handle. */
    void attach(QWindow &window)
    {
        m_window = reinterpret_cast<HWND>(window.winId());
        m_topInset = 0;
        SetWindowPos(m_window, nullptr, 0, 0, 0, 0,
                     SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
    }

    /** Lets the title bar paint the top frame while retaining its native resize target. */
    bool nativeEventFilter(const QByteArray &eventType, void *data, qintptr *result) override
    {
        if (eventType != "windows_generic_MSG")
            return false;
        const auto &message = *static_cast<const MSG *>(data);
        if (!m_window || message.hwnd != m_window)
            return false;
        if (message.message == WM_NCDESTROY)
            m_window = nullptr;
        if ((message.message != WM_NCCALCSIZE && message.message != WM_NCHITTEST)
            || IsZoomed(message.hwnd) || IsIconic(message.hwnd))
            return false;

        if (message.message == WM_NCCALCSIZE && message.wParam) {
            auto &client = reinterpret_cast<NCCALCSIZE_PARAMS *>(message.lParam)->rgrc[0];
            const LONG top = client.top;
            *result = DefWindowProcW(message.hwnd, message.message, message.wParam, message.lParam);
            m_topInset = client.top - top;
            client.top = top;
            return true;
        }

        if (message.message == WM_NCHITTEST && m_topInset > 0) {
            RECT frame{};
            const int y = GET_Y_LPARAM(message.lParam);
            if (GetWindowRect(message.hwnd, &frame) && y >= frame.top && y < frame.top + m_topInset) {
                const LRESULT hit = DefWindowProcW(message.hwnd, message.message, message.wParam, message.lParam);
                if (hit == HTCLIENT || hit == HTLEFT || hit == HTRIGHT) {
                    *result = hit == HTLEFT ? HTTOPLEFT : hit == HTRIGHT ? HTTOPRIGHT : HTTOP;
                    return true;
                }
            }
        }
        return false;
    }

private:
    HWND m_window = nullptr;
    LONG m_topInset = 0;
};

void installWindowsTitleBar(QQmlApplicationEngine &engine)
{
    QObject::connect(&engine, &QQmlApplicationEngine::objectCreated, &engine, [](QObject *root) {
        if (auto *window = qobject_cast<QWindow *>(root)) {
            static WindowsTitleBar titleBar;
            titleBar.attach(*window);
        }
    });
}
