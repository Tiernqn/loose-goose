// Works out which screens are showing something fullscreen (a game, a video, a
// presentation). Windows only: on a Mac, fullscreen apps get their own Space,
// which the overlay windows are told to stay out of.

import { createRequire } from 'node:module';

const WS_CAPTION = 0x00c00000;
const WS_MINIMIZE = 0x20000000;
const EX_TRANSPARENT = 0x20;
const EX_TOOLWINDOW = 0x80;
const EX_NOACTIVATE = 0x08000000;
const DWMWA_CLOAKED = 14;
const DESKTOP = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow']);

export function createFullscreenWatcher() {
  if (process.platform !== 'win32') return null;
  const koffi = createRequire(import.meta.url)('koffi');
  const user32 = koffi.load('user32.dll');
  const dwmapi = koffi.load('dwmapi.dll');
  const RECT = koffi.struct('GooseRect', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
  koffi.struct('GooseMonitorInfo', { cbSize: 'uint32', rcMonitor: RECT, rcWork: RECT, dwFlags: 'uint32' });
  const EnumProc = koffi.proto('bool __stdcall GooseEnumProc(intptr hwnd, intptr param)');
  const api = {
    EnumWindows: user32.func('bool __stdcall EnumWindows(GooseEnumProc *cb, intptr param)'),
    IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(intptr hwnd)'),
    GetWindowLong: user32.func('long __stdcall GetWindowLongW(intptr hwnd, int index)'),
    GetWindowRect: user32.func('bool __stdcall GetWindowRect(intptr hwnd, _Out_ GooseRect *rect)'),
    GetClassName: user32.func('int __stdcall GetClassNameW(intptr hwnd, _Out_ uint16 *name, int max)'),
    GetWindowThreadProcessId: user32.func('uint32 __stdcall GetWindowThreadProcessId(intptr hwnd, _Out_ uint32 *pid)'),
    MonitorFromWindow: user32.func('intptr __stdcall MonitorFromWindow(intptr hwnd, uint32 flags)'),
    GetMonitorInfo: user32.func('bool __stdcall GetMonitorInfoW(intptr monitor, _Inout_ GooseMonitorInfo *info)'),
    DwmGetWindowAttribute: dwmapi.func('long __stdcall DwmGetWindowAttribute(intptr hwnd, uint32 attribute, _Out_ uint32 *value, uint32 size)'),
  };
  const infoSize = koffi.sizeof('GooseMonitorInfo');
  const nameBuffer = new Uint16Array(64);

  /** Centre points, in physical pixels, of each monitor that is covered. */
  return function coveredMonitors() {
    const settled = new Set(); // monitors whose topmost real window is known
    const covered = [];
    const visit = (hwnd) => {
      if (!api.IsWindowVisible(hwnd)) return true;
      const style = api.GetWindowLong(hwnd, -16);
      if (style & WS_MINIMIZE) return true;
      const ex = api.GetWindowLong(hwnd, -20);
      if (ex & (EX_TRANSPARENT | EX_TOOLWINDOW | EX_NOACTIVATE)) return true; // overlays and helpers
      const cloaked = [0];
      if (api.DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, cloaked, 4) === 0 && cloaked[0]) return true;
      const pid = [0];
      api.GetWindowThreadProcessId(hwnd, pid);
      if (pid[0] === process.pid) return true;
      const length = api.GetClassName(hwnd, nameBuffer, nameBuffer.length);
      if (DESKTOP.has(String.fromCharCode(...nameBuffer.subarray(0, length)))) return true;
      const rect = {};
      if (!api.GetWindowRect(hwnd, rect) || rect.right - rect.left < 200 || rect.bottom - rect.top < 150) return true;
      const monitor = api.MonitorFromWindow(hwnd, 2);
      if (settled.has(monitor)) return true;
      const info = { cbSize: infoSize, rcMonitor: {}, rcWork: {}, dwFlags: 0 };
      if (!api.GetMonitorInfo(monitor, info)) return true;
      const m = info.rcMonitor;
      const fills = rect.left <= m.left && rect.top <= m.top && rect.right >= m.right && rect.bottom >= m.bottom;
      if (fills && (style & WS_CAPTION) !== WS_CAPTION) {
        covered.push({ x: Math.round((m.left + m.right) / 2), y: Math.round((m.top + m.bottom) / 2) });
        settled.add(monitor);
        return true;
      }
      // A decent-sized normal window in front means whatever is behind isn't
      // what you're looking at.
      const area = (rect.right - rect.left) * (rect.bottom - rect.top);
      if (area > (m.right - m.left) * (m.bottom - m.top) * 0.6) settled.add(monitor);
      return true;
    };
    api.EnumWindows(visit, 0);
    return covered;
  };
}
