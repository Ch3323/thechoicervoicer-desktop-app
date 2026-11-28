/* Build with 32-bit MinGW GCC from this directory:
 * gcc -std=c99 -Wall -Wextra -Werror -Os -shared -s -static-libgcc -Wl,--no-insert-timestamp -o StudioInstallerControls.dll StudioInstallerControls.c -lcomctl32 -lgdi32 -luser32 -luxtheme
 */
#define UNICODE
#define _UNICODE
#define _WIN32_WINNT 0x0600
#define _WIN32_IE 0x0600
#include <windows.h>
#include <commctrl.h>
#include <uxtheme.h>
#include <stdlib.h>
#include <wchar.h>

#ifndef BCM_SETSHIELD
#define BCM_SETSHIELD 0x160C
#endif
#ifndef IDI_SHIELD
#define IDI_SHIELD MAKEINTRESOURCEW(32518)
#endif
#ifndef BS_TYPEMASK
#define BS_TYPEMASK 0x000F
#endif
#ifndef UISF_HIDEFOCUS
#define UISF_HIDEFOCUS 0x0001
#define UISF_HIDEACCEL 0x0002
#endif
#ifndef DT_HIDEPREFIX
#define DT_HIDEPREFIX 0x00100000
#endif

enum ControlRole { PRIMARY = 1, SECONDARY, OPTION };
static const WCHAR roleProperty[] = L"StudioInstaller.ControlRole";
static const WCHAR shieldProperty[] = L"StudioInstaller.ElevationShield";

static const COLORREF surface = RGB(17, 27, 28);
static const COLORREF secondary = RGB(26, 40, 41);
static const COLORREF accent = RGB(38, 55, 56);
static const COLORREF border = RGB(48, 65, 67);
static const COLORREF muted = RGB(149, 167, 167);
static const COLORREF foreground = RGB(243, 245, 239);
static const COLORREF cyan = RGB(25, 217, 232);
static const COLORREF pressedCyan = RGB(17, 168, 180);
static const COLORREF onCyan = RGB(5, 19, 22);

static void fill(HDC dc, const RECT *rect, COLORREF color)
{
    HBRUSH brush = CreateSolidBrush(color);
    FillRect(dc, rect, brush);
    DeleteObject(brush);
}

static void shape(HDC dc, RECT rect, COLORREF fillColor, COLORREF edgeColor, int radius, BOOL round)
{
    HPEN pen = CreatePen(PS_SOLID, 1, edgeColor);
    HBRUSH brush = CreateSolidBrush(fillColor);
    HGDIOBJ oldPen = SelectObject(dc, pen);
    HGDIOBJ oldBrush = SelectObject(dc, brush);
    if (round)
        Ellipse(dc, rect.left, rect.top, rect.right, rect.bottom);
    else
        RoundRect(dc, rect.left, rect.top, rect.right, rect.bottom, radius, radius);
    SelectObject(dc, oldBrush);
    SelectObject(dc, oldPen);
    DeleteObject(brush);
    DeleteObject(pen);
}

static void drawControl(const NMCUSTOMDRAW *draw, enum ControlRole role)
{
    HWND button = draw->hdr.hwndFrom;
    HDC dc = draw->hdc;
    RECT textRect = draw->rc;
    WCHAR text[512];
    GetWindowTextW(button, text, sizeof(text) / sizeof(*text));
    int saved = SaveDC(dc);
    HFONT font = (HFONT)SendMessageW(button, WM_GETFONT, 0, 0);
    if (font)
        SelectObject(dc, font);
    SetBkMode(dc, TRANSPARENT);

    BOOL enabled = IsWindowEnabled(button);
    BOOL hot = (draw->uItemState & CDIS_HOT) != 0;
    BOOL pressed = (SendMessageW(button, BM_GETSTATE, 0, 0) & BST_PUSHED) != 0;
    LRESULT uiState = SendMessageW(button, WM_QUERYUISTATE, 0, 0);
    BOOL showFocus = GetFocus() == button && !(uiState & UISF_HIDEFOCUS);
    UINT textFlags = DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS;
    if (uiState & UISF_HIDEACCEL)
        textFlags |= DT_HIDEPREFIX;
    if (GetWindowLongW(button, GWL_EXSTYLE) & WS_EX_RTLREADING)
        textFlags |= DT_RTLREADING;
    COLORREF textColor = enabled ? foreground : muted;
    int dpi = GetDeviceCaps(dc, LOGPIXELSX);

    if (role == OPTION) {
        BOOL selected = SendMessageW(button, BM_GETCHECK, 0, 0) == BST_CHECKED;
        LONG style = GetWindowLongW(button, GWL_STYLE);
        BOOL radio = (style & BS_TYPEMASK) == BS_AUTORADIOBUTTON ||
                     (style & BS_TYPEMASK) == BS_RADIOBUTTON;
        int size = MulDiv(13, dpi, 96);
        RECT mark = draw->rc;
        mark.top += (mark.bottom - mark.top - size) / 2;
        mark.bottom = mark.top + size;
        mark.right = mark.left + size;
        COLORREF edge = selected && enabled ? cyan : muted;
        fill(dc, &draw->rc, surface);
        shape(dc, mark, hot ? accent : surface, edge, MulDiv(3, dpi, 96), radio);
        if (selected && radio) {
            InflateRect(&mark, -MulDiv(3, dpi, 96), -MulDiv(3, dpi, 96));
            shape(dc, mark, edge, edge, 0, TRUE);
        } else if (selected) {
            HPEN pen = CreatePen(PS_SOLID, MulDiv(2, dpi, 96), edge);
            HGDIOBJ oldPen = SelectObject(dc, pen);
            MoveToEx(dc, mark.left + size / 4, mark.top + size / 2, NULL);
            LineTo(dc, mark.left + size * 5 / 12, mark.top + size * 2 / 3);
            LineTo(dc, mark.left + size * 3 / 4, mark.top + size / 3);
            SelectObject(dc, oldPen);
            DeleteObject(pen);
        }
        textRect.left += size + MulDiv(6, dpi, 96);
        textFlags |= DT_LEFT;
    } else {
        COLORREF face = role == PRIMARY && enabled ? (pressed ? pressedCyan : cyan) :
                        enabled ? (hot || pressed ? accent : secondary) : surface;
        COLORREF edge = enabled && (hot || showFocus || role == PRIMARY) ? cyan : border;
        fill(dc, &draw->rc, surface);
        shape(dc, draw->rc, face, edge, MulDiv(7, dpi, 96), FALSE);
        if (role == PRIMARY && enabled)
            textColor = onCyan;
        if (GetPropW(button, shieldProperty)) {
            int size = MulDiv(12, dpi, 96);
            HICON shield = LoadIconW(NULL, IDI_SHIELD);
            if (shield) {
                DrawIconEx(dc, textRect.left + MulDiv(6, dpi, 96),
                           textRect.top + (textRect.bottom - textRect.top - size) / 2,
                           shield, size, size, 0, NULL, DI_NORMAL);
                textRect.left += size + MulDiv(8, dpi, 96);
            }
        }
        textFlags |= DT_CENTER;
    }
    SetTextColor(dc, textColor);
    DrawTextW(dc, text, -1, &textRect, textFlags);
    if (showFocus) {
        if (role == OPTION) {
            SIZE extent;
            GetTextExtentPoint32W(dc, text, (int)wcslen(text), &extent);
            textRect.right = min(textRect.right, textRect.left + extent.cx + 2);
        }
        InflateRect(&textRect, -2, -2);
        DrawFocusRect(dc, &textRect);
    }
    if (saved)
        RestoreDC(dc, saved);
}

static LRESULT CALLBACK drawDialogControls(HWND window, UINT message, WPARAM wParam,
                                           LPARAM lParam, UINT_PTR id, DWORD_PTR data)
{
    (void)data;
    if (message == WM_NOTIFY && lParam && ((NMHDR *)lParam)->code == (UINT)NM_CUSTOMDRAW) {
        const NMCUSTOMDRAW *draw = (const NMCUSTOMDRAW *)lParam;
        enum ControlRole role = (enum ControlRole)(UINT_PTR)GetPropW(draw->hdr.hwndFrom, roleProperty);
        if (role && draw->dwDrawStage == CDDS_PREPAINT) {
            drawControl(draw, role);
            return CDRF_SKIPDEFAULT;
        }
    } else if (message == WM_NCDESTROY) {
        RemoveWindowSubclass(window, drawDialogControls, id);
    }
    return DefSubclassProc(window, message, wParam, lParam);
}

static LRESULT CALLBACK trackControlState(HWND window, UINT message, WPARAM wParam,
                                          LPARAM lParam, UINT_PTR id, DWORD_PTR data)
{
    (void)data;
    if (message == BCM_SETSHIELD) {
        if (lParam)
            SetPropW(window, shieldProperty, (HANDLE)1);
        else
            RemovePropW(window, shieldProperty);
        InvalidateRect(window, NULL, FALSE);
    } else if (message == WM_NCDESTROY) {
        RemovePropW(window, roleProperty);
        RemovePropW(window, shieldProperty);
        RemoveWindowSubclass(window, trackControlState, id);
    }
    return DefSubclassProc(window, message, wParam, lParam);
}

static void applyButtonTheme(HWND button, enum ControlRole role)
{
    if (!button || role < PRIMARY || role > OPTION)
        return;
    if (!SetWindowSubclass(GetParent(button), drawDialogControls, 0, 0))
        return;
    if (!SetWindowSubclass(button, trackControlState, 0, 0))
        return;
    SetPropW(button, roleProperty, (HANDLE)(UINT_PTR)role);
    InvalidateRect(button, NULL, TRUE);
}

static LRESULT CALLBACK colorProgressPage(HWND window, UINT message, WPARAM wParam,
                                          LPARAM lParam, UINT_PTR id, DWORD_PTR data)
{
    HBRUSH brush = (HBRUSH)data;
    if (message == WM_CTLCOLORDLG || message == WM_CTLCOLORSTATIC) {
        SetTextColor((HDC)wParam, foreground);
        SetBkColor((HDC)wParam, surface);
        return (LRESULT)brush;
    }
    if (message == WM_NCDESTROY) {
        RemoveWindowSubclass(window, colorProgressPage, id);
        DeleteObject(brush);
    }
    return DefSubclassProc(window, message, wParam, lParam);
}

/* Control IDs from the NSIS InstFiles dialog template. */
enum ProgressControls { PROGRESS_BAR = 1004, PROGRESS_STATUS = 1006,
                        PROGRESS_LOG = 1016, PROGRESS_DETAILS = 1027 };

static void applyProgressTheme(HWND page, HWND bar)
{
    HBRUSH brush = CreateSolidBrush(surface);
    if (brush && !SetWindowSubclass(page, colorProgressPage, 0, (DWORD_PTR)brush))
        DeleteObject(brush);
    applyButtonTheme(GetDlgItem(page, PROGRESS_DETAILS), SECONDARY);
    HWND log = GetDlgItem(page, PROGRESS_LOG);
    ListView_SetBkColor(log, surface);
    ListView_SetTextBkColor(log, surface);
    ListView_SetTextColor(log, foreground);
    SetWindowTheme(bar, L"", L"");
    SendMessageW(bar, PBM_SETBKCOLOR, 0, secondary);
    SendMessageW(bar, PBM_SETBARCOLOR, 0, cyan);
}

static HHOOK progressHook;
static HWND uninstallWizard;

/* electron-builder has no uninstall-progress show callback. Wait on the GUI
 * thread for the native InstFiles child dialog, then remove the hook. */
static LRESULT CALLBACK findUninstallProgress(int code, WPARAM wParam, LPARAM lParam)
{
    if (code == HC_ACTION) {
        const CWPRETSTRUCT *event = (const CWPRETSTRUCT *)lParam;
        HWND page = event->hwnd;
        if (page == uninstallWizard && event->message == WM_NCDESTROY) {
            UnhookWindowsHookEx(progressHook);
            progressHook = NULL;
        } else if ((event->message == WM_INITDIALOG || event->message == WM_SHOWWINDOW) &&
                   GetParent(page) == uninstallWizard) {
            HWND bar = GetDlgItem(page, PROGRESS_BAR);
            if (bar && GetDlgItem(page, PROGRESS_STATUS) && GetDlgItem(page, PROGRESS_LOG)) {
                UnhookWindowsHookEx(progressHook);
                progressHook = NULL;
                applyProgressTheme(page, bar);
            }
        }
    }
    return CallNextHookEx(NULL, code, wParam, lParam);
}

static BOOL paintArtwork(HWND window, HDC target, HBITMAP image)
{
    BITMAP source;
    RECT destination;
    if (!GetObjectW(image, sizeof(source), &source) || !GetClientRect(window, &destination))
        return FALSE;
    HDC imageDc = CreateCompatibleDC(target);
    if (!imageDc)
        return FALSE;
    HGDIOBJ previous = SelectObject(imageDc, image);
    int saved = SaveDC(target);
    SetStretchBltMode(target, HALFTONE);
    SetBrushOrgEx(target, 0, 0, NULL);
    BOOL painted = StretchBlt(target, 0, 0, destination.right, destination.bottom,
                              imageDc, 0, 0, source.bmWidth, source.bmHeight, SRCCOPY);
    if (saved)
        RestoreDC(target, saved);
    SelectObject(imageDc, previous);
    DeleteDC(imageDc);
    return painted;
}

static LRESULT CALLBACK drawArtwork(HWND window, UINT message, WPARAM wParam,
                                     LPARAM lParam, UINT_PTR id, DWORD_PTR data)
{
    HBITMAP image = (HBITMAP)data;
    if (message == WM_PAINT) {
        PAINTSTRUCT paint;
        HDC dc = BeginPaint(window, &paint);
        if (!paintArtwork(window, dc, image))
            DefSubclassProc(window, WM_PRINTCLIENT, (WPARAM)dc, PRF_CLIENT);
        EndPaint(window, &paint);
        return 0;
    }
    if (message == WM_PRINTCLIENT && paintArtwork(window, (HDC)wParam, image))
        return 0;
    if (message == WM_NCDESTROY) {
        RemoveWindowSubclass(window, drawArtwork, id);
        DeleteObject(image);
    }
    return DefSubclassProc(window, message, wParam, lParam);
}

static LRESULT CALLBACK drawDivider(HWND window, UINT message, WPARAM wParam,
                                    LPARAM lParam, UINT_PTR id, DWORD_PTR data)
{
    (void)data;
    if (message == WM_PAINT) {
        PAINTSTRUCT paint;
        HDC dc = BeginPaint(window, &paint);
        fill(dc, &paint.rcPaint, border);
        EndPaint(window, &paint);
        return 0;
    }
    if (message == WM_PRINTCLIENT) {
        RECT bounds;
        GetClientRect(window, &bounds);
        fill((HDC)wParam, &bounds, border);
        return 0;
    }
    if (message == WM_ERASEBKGND)
        return 1;
    if (message == WM_NCDESTROY)
        RemoveWindowSubclass(window, drawDivider, id);
    return DefSubclassProc(window, message, wParam, lParam);
}

/* NSIS Unicode plug-in stack. */
typedef struct StackEntry {
    struct StackEntry *next;
    WCHAR text[1];
} StackEntry;

static StackEntry *popEntry(StackEntry **stack)
{
    StackEntry *entry = *stack;
    if (entry)
        *stack = entry->next;
    return entry;
}

static unsigned long popNumber(StackEntry **stack)
{
    StackEntry *entry = popEntry(stack);
    if (!entry)
        return 0;
    unsigned long value = wcstoul(entry->text, NULL, 10);
    GlobalFree(entry);
    return value;
}

__declspec(dllexport) void StyleDivider(HWND parent, int stringSize, WCHAR *variables,
                                       StackEntry **stack, void *extra)
{
    (void)parent;
    (void)stringSize;
    (void)variables;
    (void)extra;
    HWND control = (HWND)(UINT_PTR)popNumber(stack);
    RECT bounds;
    if (GetWindowRect(control, &bounds) && SetWindowSubclass(control, drawDivider, 0, 0)) {
        LONG style = GetWindowLongW(control, GWL_STYLE);
        SetWindowLongW(control, GWL_STYLE, style & ~SS_TYPEMASK);
        SetWindowPos(control, NULL, 0, 0, bounds.right - bounds.left, 1,
                     SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOZORDER | SWP_FRAMECHANGED);
        InvalidateRect(control, NULL, FALSE);
    }
}

__declspec(dllexport) void ApplyArtwork(HWND parent, int stringSize, WCHAR *variables,
                                       StackEntry **stack, void *extra)
{
    (void)parent;
    (void)stringSize;
    (void)variables;
    (void)extra;
    HWND control = (HWND)(UINT_PTR)popNumber(stack);
    StackEntry *file = popEntry(stack);
    if (!file)
        return;
    HBITMAP image = control ? LoadImageW(NULL, file->text, IMAGE_BITMAP, 0, 0,
                                         LR_LOADFROMFILE | LR_CREATEDIBSECTION) : NULL;
    GlobalFree(file);
    if (!image)
        return;
    if (!SetWindowSubclass(control, drawArtwork, 0, (DWORD_PTR)image)) {
        DeleteObject(image);
        return;
    }
    InvalidateRect(control, NULL, FALSE);
}

__declspec(dllexport) void SpaceNavigation(HWND parent, int stringSize, WCHAR *variables,
                                          StackEntry **stack, void *extra)
{
    (void)stringSize;
    (void)variables;
    (void)extra;
    HWND back = (HWND)(UINT_PTR)popNumber(stack);
    HWND next = (HWND)(UINT_PTR)popNumber(stack);
    HWND cancel = (HWND)(UINT_PTR)popNumber(stack);
    RECT backBounds, nextBounds, cancelBounds;
    if (!GetWindowRect(back, &backBounds) || !GetWindowRect(next, &nextBounds) ||
        !GetWindowRect(cancel, &cancelBounds))
        return;
    int backLeft;
    if (nextBounds.right <= cancelBounds.left) {
        int gap = cancelBounds.left - nextBounds.right;
        backLeft = nextBounds.left - gap - (backBounds.right - backBounds.left);
    } else if (cancelBounds.right <= nextBounds.left) {
        int gap = nextBounds.left - cancelBounds.right;
        backLeft = nextBounds.right + gap;
    } else {
        return;
    }
    OffsetRect(&backBounds, backLeft - backBounds.left, 0);
    MapWindowPoints(NULL, parent, (POINT *)&backBounds, 2);
    SetWindowPos(back, NULL, backBounds.left, backBounds.top, 0, 0,
                 SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOSIZE);
}

__declspec(dllexport) void Apply(HWND parent, int stringSize, WCHAR *variables,
                                StackEntry **stack, void *extra)
{
    (void)parent;
    (void)stringSize;
    (void)variables;
    (void)extra;
    HWND button = (HWND)(UINT_PTR)popNumber(stack);
    enum ControlRole role = (enum ControlRole)popNumber(stack);
    applyButtonTheme(button, role);
}

__declspec(dllexport) void ApplyProgress(HWND parent, int stringSize, WCHAR *variables,
                                        StackEntry **stack, void *extra)
{
    (void)parent;
    (void)stringSize;
    (void)variables;
    (void)extra;
    HWND page = (HWND)(UINT_PTR)popNumber(stack);
    HWND bar = GetDlgItem(page, PROGRESS_BAR);
    if (bar)
        applyProgressTheme(page, bar);
}

__declspec(dllexport) void WatchUninstallProgress(HWND parent, int stringSize, WCHAR *variables,
                                                 StackEntry **stack, void *extra)
{
    (void)parent;
    (void)stringSize;
    (void)variables;
    (void)extra;
    uninstallWizard = (HWND)(UINT_PTR)popNumber(stack);
    if (uninstallWizard && !progressHook) {
        progressHook = SetWindowsHookExW(WH_CALLWNDPROCRET, findUninstallProgress,
                                        NULL, GetCurrentThreadId());
    }
}
