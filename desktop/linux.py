"""GTK 3 front end. Commands travel over inherited pipes, never a shell."""
import os
import sys

try:
    import gi
    gi.require_version("Gtk", "3.0")
    from gi.repository import Gtk, Gdk, GLib, GdkPixbuf
    if not Gtk.init_check()[0]:
        sys.exit(2)
except (ImportError, ValueError):
    sys.exit(2)

if sys.argv[1] == "--choose":
    dialog = Gtk.FileChooserNative.new("Open Canvas", None, Gtk.FileChooserAction.SELECT_FOLDER,
                                       "Open folder", "Cancel")
    if dialog.run() != Gtk.ResponseType.ACCEPT:
        sys.exit(1)
    print(dialog.get_filename())
    sys.exit()

path, icon, first = sys.argv[1:]
link = ""
embedded = False
window = Gtk.Window(title="Open Canvas", resizable=False)
window.set_icon_from_file(icon)
window.set_position(Gtk.WindowPosition.CENTER)
panel = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8, margin=18)
window.add(panel)
css = Gtk.CssProvider()
css.load_from_data(b"""
window {background:#f3f6fb;color:#14213a}
button {border-radius:10px;padding:7px 12px;background:#fafbfe;color:#172942;border:1px solid #ccd6e4}
button:hover {background:#e0ebff}
button.primary {background:#1166ef;color:white;border-color:#095ce6;text-shadow:none}
button.primary:hover {background:#064ed3}
#name {font-size:16pt;font-weight:600}
#live {color:#08754f;font-weight:bold}
#paused {color:#914900;font-weight:bold}
#note {font-size:9pt;color:#55637b}
""")
Gtk.StyleContext.add_provider_for_screen(window.get_screen(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
panel.add(Gtk.Image.new_from_pixbuf(GdkPixbuf.Pixbuf.new_from_file_at_scale(icon, 38, 38, True)))
name = Gtk.Label(label=os.path.basename(os.path.normpath(path)) or "/", name="name",
                 max_width_chars=26, ellipsize=3, tooltip_text=path)
panel.add(name)
state = Gtk.Label(label="Opening…")
panel.add(state)
actions = Gtk.Box(spacing=8, halign=Gtk.Align.CENTER)
panel.add(actions)
note = Gtk.Label(name="note")
panel.add(note)
menu = Gtk.Menu()


def send(command):
    print(command, flush=True)


def restore(*_):
    window.present()


def close(*_):
    global first
    if embedded:
        window.hide()
    else:
        window.iconify()
    if first == "1":
        send("seen")
        first = "0"
        note.hide()
    return True


def connection(_, connected):
    global embedded
    embedded = connected
    if not connected and not window.get_visible():
        restore()
    note.set_text("Close to keep running in the panel." if embedded else
                  "Close to minimize. Reopen from the taskbar.")


def copy(*_):
    clipboard = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
    clipboard.set_text(link, -1)
    clipboard.store()


def toggle(*_):
    actions.set_sensitive(False)
    switch.set_sensitive(False)
    send("pause" if link else "resume")


def item(title, callback):
    entry = Gtk.MenuItem(label=title)
    menu.append(entry)
    entry.connect("activate", callback)
    return entry


def button(title, callback):
    control = Gtk.Button(label=title)
    control.connect("clicked", callback)
    actions.add(control)
    return control


item("Show Open Canvas", restore)
launch = lambda *_: send("open")
quit_app = lambda *_: Gtk.main_quit()
open_item = item("Open canvas", launch)
copy_item = item("Copy link", copy)
switch = item("Pause", toggle)
item("Quit Open Canvas", quit_app)
menu.show_all()
primary = button("Open canvas", launch)
primary.get_style_context().add_class("primary")
duplicate = button("Copy link", copy)
pause = button("Pause", toggle)
button("Quit", quit_app)
window.connect("delete-event", close)
connection(None, False)
try:
    gi.require_version("AyatanaAppIndicator3", "0.1")
    from gi.repository import AyatanaAppIndicator3 as Indicator
    tray = Indicator.Indicator.new("open-canvas", icon, Indicator.IndicatorCategory.APPLICATION_STATUS)
    tray.connect("connection-changed", connection)
    tray.set_menu(menu)
    if hasattr(tray, "set_secondary_activate_target"):
        tray.set_secondary_activate_target(menu.get_children()[0])
    tray.set_status(Indicator.IndicatorStatus.ACTIVE)
except (ImportError, ValueError):
    tray = Gtk.StatusIcon.new_from_file(icon)
    tray.connect("activate", restore)
    tray.connect("notify::embedded", lambda obj, _: connection(obj, obj.is_embedded()))
    tray.connect("popup-menu", lambda obj, b, t: menu.popup_at_pointer(None))
    connection(tray, tray.is_embedded())


pending = b""


def receive(_, condition):
    global link, pending
    data = os.read(0, 4096)
    if not data:
        Gtk.main_quit()
        return False
    *lines, pending = (pending + data).split(b"\n")
    for line in lines:
        message = line.decode()
        if message == "show":
            restore()
            continue
        link = "" if message == "paused" else message
        title = "Live" if link else "Paused"
        state.set_name(title.lower())
        state.set_text(("●  " if link else "Ⅱ  ") + title)
        window.set_title(title + " · Open Canvas")
        for control in (primary, duplicate):
            control.set_visible(bool(link))
        for control in (open_item, copy_item):
            control.set_sensitive(bool(link))
        actions.set_sensitive(True)
        switch.set_sensitive(True)
        for control in (switch, pause):
            control.set_label("Pause" if link else "Resume")
        style = pause.get_style_context()
        (style.remove_class if link else style.add_class)("primary")
        if isinstance(tray, Gtk.StatusIcon):
            tray.set_tooltip_text(window.get_title())
        else:
            tray.set_title(window.get_title())
            tray.set_label("" if link else "Ⅱ", "")
    return True


window.show_all()
actions.set_sensitive(False)
note.set_visible(first == "1")
GLib.io_add_watch(0, GLib.IO_IN | GLib.IO_HUP, receive)
send("ready")
Gtk.main()
send("quit")
