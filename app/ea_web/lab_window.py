"""Bind just the fresh Win32 app window created for this launch.

The executable may hand off to an existing browser process. PID alone, an
active window or a user-supplied window handle are therefore insufficient.
The standalone launcher and the page share an unlogged fragment. The page
briefly sets a separate challenge caption so we can bind a new top-level
window. Never fall back to a tab, a different handle or the foreground app.
"""
from __future__ import annotations

import ctypes
import os
import secrets
import threading
import time
from ctypes import wintypes as wt

TITLE = "Engineering Archive · 2.0.3"
SETTING = "ui:lab13-minimize"


class _Windows:
    def __init__(self, executable):
        self.exe = os.path.normcase(os.path.realpath(executable))
        self.user = u = ctypes.WinDLL("user32", use_last_error=True)
        self.kernel = k = ctypes.WinDLL("kernel32")
        self.callback = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
        u.EnumWindows.argtypes = self.callback, wt.LPARAM
        u.IsWindowVisible.argtypes = (wt.HWND,)
        u.IsIconic.argtypes = (wt.HWND,)
        u.GetWindowTextW.argtypes = u.GetClassNameW.argtypes = (wt.HWND, wt.LPWSTR, ctypes.c_int)
        u.GetWindowThreadProcessId.argtypes = wt.HWND, ctypes.POINTER(wt.DWORD)
        u.ShowWindowAsync.argtypes = wt.HWND, ctypes.c_int
        u.SetForegroundWindow.argtypes = (wt.HWND,)
        k.OpenProcess.argtypes = wt.DWORD, wt.BOOL, wt.DWORD
        k.OpenProcess.restype = wt.HANDLE
        k.QueryFullProcessImageNameW.argtypes = wt.HANDLE, wt.DWORD, wt.LPWSTR, ctypes.POINTER(wt.DWORD)
        k.CloseHandle.argtypes = (wt.HANDLE,)

    def handles(self):
        result = set()

        @self.callback
        def collect(handle, _):
            result.add(handle)
            return True

        ctypes.set_last_error(0)
        if not self.user.EnumWindows(collect, 0) and ctypes.get_last_error():
            raise ctypes.WinError(ctypes.get_last_error())
        return result

    def identity(self, handle, title):
        u, k = self.user, self.kernel
        if not u.IsWindowVisible(handle):
            return None
        name = ctypes.create_unicode_buffer(128)
        if not u.GetClassNameW(handle, name, len(name)) or name.value != "Chrome_WidgetWin_1":
            return None
        pid = wt.DWORD()
        tid = u.GetWindowThreadProcessId(handle, ctypes.byref(pid))
        proc = k.OpenProcess(0x1000, False, pid.value) if tid and pid.value else None
        if not proc:
            return None
        try:
            buf = ctypes.create_unicode_buffer(32768)
            size = wt.DWORD(len(buf))
            if not k.QueryFullProcessImageNameW(proc, 0, buf, ctypes.byref(size)):
                return None
            if os.path.normcase(os.path.realpath(buf.value)) != self.exe:
                return None
        finally:
            k.CloseHandle(proc)
        # Ordinary browser windows append browser/profile text. Never guess
        # with a prefix or partial title when an exact caption is unavailable.
        if not u.GetWindowTextW(handle, name, len(name)) or name.value != title:
            return None
        return handle, pid.value, tid

    def restore(self, handle):
        if self.user.IsIconic(handle) and not self.user.ShowWindowAsync(handle, 9):
            return False
        # Windows can decline foreground activation. In that case the
        # verified window still exists, so don't launch a second copy.
        self.user.SetForegroundWindow(handle)
        return True

    def minimize(self, handle):
        # SW_SHOWMINNOACTIVE never brings the target to the foreground.
        return bool(self.user.IsIconic(handle) or self.user.ShowWindowAsync(handle, 7))


class LabWindow:
    def __init__(self, executable, *, windows=None):
        self._windows = windows or _Windows(executable)
        self._old = self._windows.handles()
        self._secret = secrets.token_hex(24)
        self._nonce = secrets.token_hex(12)
        self._identity = None
        self._lock = threading.Lock()
        self._deadline = time.monotonic() + 180

    @property
    def fragment(self):
        return "#ea-window=" + self._secret + "." + self._nonce

    def _authorized(self, key):
        return (type(key) is str and len(key) == len(self._secret) and key.isascii()
                and secrets.compare_digest(key, self._secret))

    def claim(self, key):
        with self._lock:
            if not self._authorized(key):
                return False
            w = self._windows
            if self._identity:
                return w.identity(self._identity[0], TITLE + " · " + self._nonce) == self._identity
            if time.monotonic() > self._deadline:
                return False
            candidates = [w.identity(hwnd, TITLE + " · " + self._nonce)
                          for hwnd in w.handles() - self._old]
            eligible = [item for item in candidates if item is not None]
            if len(eligible) != 1:
                return False
            self._identity = eligible[0]
            self._old.clear()
            return True

    def current(self, hwnd):
        with self._lock:
            return bool(self._identity and self._identity[0] == hwnd
                        and self._windows.identity(hwnd, TITLE) == self._identity)

    def present(self):
        with self._lock:
            if not self._identity:
                return False
            try:
                return self._windows.identity(self._identity[0], TITLE) == self._identity
            except (OSError, AttributeError):
                return False

    def restore(self):
        with self._lock:
            if not self._identity:
                return False
            hwnd = self._identity[0]
            try:
                return (self._windows.identity(hwnd, TITLE) == self._identity
                        and self._windows.restore(hwnd))
            except (OSError, AttributeError):
                return False

    def minimize_after_open(self, key):
        with self._lock:
            if not self._identity or not self._authorized(key):
                return False
            hwnd = self._identity[0]
            if self._windows.identity(hwnd, TITLE) != self._identity:
                return False
            return self._windows.minimize(hwnd)
