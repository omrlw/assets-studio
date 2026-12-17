// JavaScript for Automation, hosted by the system osascript executable.
ObjC.import('AppKit');

function run(argv) {
  const [path, icon, first] = argv;
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyRegular);
  const input = $.NSFileHandle.fileHandleWithStandardInput;
  const output = $.NSFileHandle.fileHandleWithStandardOutput;
  function send(command) {
    output.writeData($(command + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
  }
  const rect = $.NSMakeRect;
  const window = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(
    rect(0, 0, 356, first === '1' ? 192 : 166), 7, $.NSBackingStoreBuffered, false);
  window.title = 'Open Canvas';
  window.titlebarAppearsTransparent = true;
  window.releasedWhenClosed = false;
  window.center;
  const logo = $.NSImage.alloc.initWithContentsOfFile(icon);
  app.applicationIconImage = logo;
  const status = $.NSStatusBar.systemStatusBar.statusItemWithLength($.NSVariableStatusItemLength);
  const small = $.NSImage.alloc.initWithContentsOfFile(icon);
  small.size = $.NSMakeSize(18, 18);
  status.button.image = small;
  const menu = $.NSMenu.alloc.initWithTitle('Open Canvas');
  let link = '', seen = first !== '1', pending = '';
  function restore() {
    app.activateIgnoringOtherApps(true);
    window.makeKeyAndOrderFront(null);
  }
  function hide() {
    if (status.visible) window.orderOut(null);
    else window.miniaturize(null);
    if (!seen) {
      seen = true;
      note.hidden = true;
      send('seen');
    }
    return false;
  }
  function receive() {
    // JXA can expose NSData.length as a truthy proxy even for an empty read.
    const chunk = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input.availableData, $.NSUTF8StringEncoding));
    if (!chunk) { app.terminate(null); return; }
    pending += chunk;
    const lines = pending.split('\n');
    pending = lines.pop();
    lines.forEach(function (line) {
      if (line === 'show') { restore(); return; }
      link = line === 'paused' ? '' : line;
      state.stringValue = link ? '●  Live' : 'Ⅱ  Paused';
      state.textColor = link ? $.NSColor.systemGreenColor : $.NSColor.systemOrangeColor;
      status.button.title = link ? '' : ' Ⅱ';
      status.button.toolTip = link ? 'Open Canvas · Live' : 'Open Canvas · Paused';
      openButton.hidden = copyButton.hidden = !link;
      openItem.enabled = copyItem.enabled = !!link;
      toggleButton.title = toggleItem.title = link ? 'Pause' : 'Resume';
      toggleButton.enabled = toggleItem.enabled = true;
      toggleButton.setFrame(rect(link ? 237 : 118, base, 110, 34));
      openButton.keyEquivalent = link ? '\r' : '';
      toggleButton.keyEquivalent = link ? '' : '\r';
    });
    input.waitForDataInBackgroundAndNotify;
  }
  function action(fn) { return { types: ['void', ['id']], implementation: function (sender) { fn(sender); } }; }
  ObjC.registerSubclass({
    name: 'CanvasController', superclass: 'NSObject',
    methods: {
      'windowShouldClose:': { types: ['bool', ['id']], implementation: hide },
      'applicationShouldHandleReopen:hasVisibleWindows:': {
        types: ['bool', ['id', 'bool']], implementation: function () { restore(); return true; }
      },
      'receive:': action(function () {
        try { receive(); } catch (error) { console.log(error.message); app.terminate(null); }
      }),
      'restore:': action(restore),
      'closeCanvas:': action(hide),
      'statusClick:': action(function () {
        const event = app.currentEvent;
        if (event.type === 4 || (event.modifierFlags & 262144))
          menu.popUpMenuPositioningItemAtLocationInView(null, $.NSMakePoint(0, 0), status.button);
        else restore();
      }),
      'launchCanvas:': action(function () { send('open'); }),
      'copyLink:': action(function () {
        const board = $.NSPasteboard.generalPasteboard;
        board.clearContents;
        board.setStringForType(link, $.NSPasteboardTypeString);
      }),
      'toggleServer:': action(function () {
        toggleButton.enabled = toggleItem.enabled = false;
        send(link ? 'pause' : 'resume');
      }),
      'quitCanvas:': action(function () { send('quit'); app.terminate(null); })
    }
  });
  const controller = $.CanvasController.alloc.init;
  app.delegate = controller;
  window.delegate = controller;
  status.button.target = controller;
  status.button.action = 'statusClick:';
  status.button.sendActionOn(4 | 16);
  function item(parent, title, selector, key) {
    const entry = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(title, selector, key || '');
    entry.target = controller;
    parent.addItem(entry);
    return entry;
  }
  menu.autoenablesItems = false;
  item(menu, 'Show Open Canvas', 'restore:');
  const openItem = item(menu, 'Open canvas', 'launchCanvas:');
  const copyItem = item(menu, 'Copy link', 'copyLink:');
  const toggleItem = item(menu, 'Pause', 'toggleServer:');
  menu.addItem($.NSMenuItem.separatorItem);
  item(menu, 'Quit Open Canvas', 'quitCanvas:', 'q');
  const bar = $.NSMenu.alloc.init;
  const root = $.NSMenuItem.alloc.init;
  bar.addItem(root);
  const appMenu = $.NSMenu.alloc.initWithTitle('Open Canvas');
  item(appMenu, 'Show Open Canvas', 'restore:');
  item(appMenu, 'Close Window', 'closeCanvas:', 'w');
  item(appMenu, 'Quit Open Canvas', 'quitCanvas:', 'q');
  root.submenu = appMenu;
  app.mainMenu = bar;
  function label(text, y, size) {
    const field = $.NSTextField.labelWithString(text);
    field.setFrame(rect(14, y, 328, size + 9));
    field.alignment = $.NSTextAlignmentCenter;
    field.font = $.NSFont.systemFontOfSizeWeight(size, $.NSFontWeightMedium);
    field.cell.lineBreakMode = $.NSLineBreakByTruncatingMiddle;
    window.contentView.addSubview(field);
    return field;
  }
  const base = seen ? 16 : 42;
  const art = $.NSImageView.alloc.initWithFrame(rect(160, base + 93, 36, 36));
  art.image = logo;
  art.imageScaling = $.NSImageScaleProportionallyUpOrDown;
  window.contentView.addSubview(art);
  label(ObjC.unwrap($(path).lastPathComponent), base + 61, 19).toolTip = path;
  const state = label('Opening…', base + 38, 13);
  const note = label('Close to keep running in the menu bar.', 10, 11);
  note.textColor = $.NSColor.secondaryLabelColor;
  note.hidden = seen;
  function button(title, selector, x, width) {
    const control = $.NSButton.buttonWithTitleTargetAction(title, controller, selector);
    control.setFrame(rect(x, base, width, 34));
    window.contentView.addSubview(control);
    return control;
  }
  const openButton = button('Open canvas', 'launchCanvas:', 9, 128);
  const copyButton = button('Copy link', 'copyLink:', 137, 100);
  const toggleButton = button('Pause', 'toggleServer:', 237, 110);
  $.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(
    controller, 'receive:', $.NSFileHandleDataAvailableNotification, input);
  input.waitForDataInBackgroundAndNotify;
  send('ready');
  restore();
  app.run;
}
