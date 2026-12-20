// The phone's terminal: the same tabs as the web terminal (pi/userd.py keeps each one in tmux on the Pi), so closing the
// app, switching screens or locking only detaches. Shown through xterm.dart; bytes go to and from web/app/api/shell.
import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:xterm/xterm.dart';

import 'homelab.dart';
import 'lock.dart';
import 'password_field.dart';
import 'theme.dart';

/// One open tab on the Pi: its number, what runs in it now, and where.
class ShellTab {
  ShellTab.fromJson(Map<String, dynamic> j) : name = '${j['name']}', command = '${j['command'] ?? ''}', where = '${j['where'] ?? ''}';
  final String name, command, where;

  /// The program running in it, unless that's just the shell.
  String get label => command.isNotEmpty && !const {'bash', 'sh', 'zsh', 'tmux'}.contains(command) ? '$name · $command' : '$name · $where';
}

/// xterm.dart reports a swipe as Shift + wheel (codes 68 and 69), which tmux and Claude Code ignore; the wheel is 64 and 65.
/// It also sends a turn for every line the finger moves, while each turn scrolls several: every third one is enough.
class _Wheel implements TerminalMouseHandler {
  late final Terminal of;
  int _turns = 0; // in one direction, up is positive

  @override
  String? call(TerminalMouseEvent e) {
    if (!e.button.isWheel || e.state.mouseMode == MouseMode.none || e.state.mouseMode == MouseMode.clickOnly) return defaultMouseHandler(e);
    final up = e.button == TerminalMouseButton.wheelUp;
    _turns = up ? (_turns < 0 ? 1 : _turns + 1) : (_turns > 0 ? -1 : _turns - 1);
    return _turns.abs() % 3 == 1 ? wheel(of, up: up) : '';
  }
}

String wheel(Terminal t, {required bool up}) => '\x1b[<${up ? 64 : 65};${(t.viewWidth / 2).ceil()};${(t.viewHeight / 2).ceil()}M';

Terminal _fresh() {
  final handler = _Wheel();
  return handler.of = Terminal(maxLines: 5000, mouseHandler: handler);
}

/// Writes text from the Pi into the terminal as it decodes.
class _ToTerminal implements Sink<String> {
  _ToTerminal(this.of);
  final Terminal Function() of;
  @override
  void add(String data) => of().write(data);
  @override
  void close() {}
}

/// This phone's fingerprint key (android DeviceKey.kt). Saved here is only the number the Pi knows it by.
const _device = MethodChannel('homelab/key');
const _store = FlutterSecureStorage();
const _keyId = 'terminalKey';

Future<void> dropTerminalKey() async {
  await _store.delete(key: _keyId).catchError((_) {});
  await _device.invokeMethod('drop').catchError((_) => null);
}

/// The connection to the Pi's terminal tabs. It lives as long as the signed-in dashboard, not the screen, so the tab
/// you were on comes back when you return. The unlock token is kept in memory only.
class ShellSession extends ChangeNotifier {
  ShellSession(this.api);
  final Api api;

  String unlock = '';
  bool get locked => unlock.isEmpty;
  bool busy = false;
  String problem = '';
  bool ended = false;
  List<ShellTab> tabs = [];
  String? shown; // the tab on screen
  Terminal terminal = _fresh();
  bool ctrl = false; // the Ctrl key was tapped: it goes with the next letter

  String? _id; // this phone's view of the shown tab
  Timer? _settle;
  (int, int)? _size; // what the Pi was last told
  int _round = 0; // each view; an older read loop stops when it changes
  final _out = <int>[];
  bool _sending = false;
  late var _decode = const Utf8Decoder(allowMalformed: true).startChunkedConversion(_ToTerminal(() => terminal));

  Future<_Answer> _ask(String method, String path, {Object? json, List<int>? bytes, Duration? timeout}) async {
    try {
      final res = await api.shell(method, path, unlock: unlock, body: bytes ?? (json == null ? null : utf8.encode(jsonEncode(json))), timeout: timeout);
      if (res.statusCode == 423) _lock();
      return _Answer(res.statusCode, res.bodyBytes);
    } on ServerDown {
      return const _Answer(0, []);
    }
  }

  void _lock() {
    _detach();
    unlock = '';
    tabs = [];
    notifyListeners();
  }

  String? _key; // set when this phone's fingerprint opens the terminal
  bool get fingerprint => _key != null;
  bool canFingerprint = false; // a reader with a finger enrolled; without one the app never mentions it

  Future<void> lookForKey() async {
    canFingerprint = await _device.invokeMethod<bool>('able').catchError((_) => false) == true;
    _key = canFingerprint ? await _store.read(key: _keyId).catchError((_) => null) : null;
    notifyListeners();
  }

  /// The dashboard password again: the terminal can change anything your user can. [remember]: from now on this phone's
  /// fingerprint does it.
  Future<void> open(String password, {bool remember = false}) async {
    busy = true;
    problem = '';
    notifyListeners();
    final a = await _ask('POST', 'unlock', json: {'password': password}, timeout: const Duration(seconds: 20));
    if (a.status == 200) {
      unlock = '${a.json['token']}';
      remember ? await _remember() : await _forget();
    }
    await _opened(a);
  }

  Future<void> _forget() async {
    _key = null;
    await dropTerminalKey();
  }

  Future<void> _remember() async {
    try {
      final spki = await _device.invokeMethod<String>('make');
      final a = await _ask('POST', 'key', json: {'kind': 'android', 'spki': spki}, timeout: const Duration(seconds: 15));
      if (a.status != 200) return; // a dashboard from before this: the password still works
      _key = '${a.json['id']}';
      await _store.write(key: _keyId, value: _key);
    } catch (_) {} // no screen lock on this phone: the password it is
  }

  Future<void> openWithFingerprint() async {
    problem = '';
    final no = await askOwner();
    if (no != null) {
      problem = no;
      return notifyListeners();
    }
    busy = true;
    notifyListeners();
    final c = await _ask('POST', 'challenge', json: {}, timeout: const Duration(seconds: 15));
    if (c.status != 200) return _opened(c);
    try {
      final signature = await _device.invokeMethod<String>('sign', '${c.json['challenge']}');
      final a = await _ask('POST', 'unlock', json: {'key': _key, 'challenge': c.json['challenge'], 'signature': signature}, timeout: const Duration(seconds: 20));
      if (a.status == 200) unlock = '${a.json['token']}';
      if (a.status == 403) await _forget(); // the password changed since: type the new one once
      await _opened(a);
    } on PlatformException catch (e) {
      if (e.code != 'owner') await _forget();
      busy = false;
      problem = '${e.message}. Use your password.';
      notifyListeners();
    }
  }

  Future<void> _opened(_Answer a) async {
    busy = false;
    if (a.status != 200) {
      problem = a.status == 0 ? 'Server down: try again when it answers.' : a.error;
      return notifyListeners();
    }
    await refresh();
    final again = tabs.where((t) => t.name == shown).firstOrNull ?? tabs.firstOrNull;
    await (again == null ? newTab() : show(again.name));
  }

  Future<void> refresh() async {
    final a = await _ask('GET', 'term', timeout: const Duration(seconds: 15));
    if (a.status == 200) {
      tabs = [for (final t in a.json['tabs'] as List) ShellTab.fromJson(t)];
      notifyListeners();
    }
  }

  /// Shows a tab: a fresh view of its shell, which goes on running on the Pi whatever happens to this one.
  Future<void> show(String tab) async {
    _detach();
    final round = ++_round;
    final again = tab == shown; // the same tab: its picture stays until the Pi has drawn it anew, so nothing goes blank
    shown = tab;
    ended = false;
    problem = '';
    if (!again) terminal = _fresh();
    final laidOut = Completer<void>();
    terminal.onOutput = _typed;
    terminal.onResize = (_, _, _, _) {
      if (!laidOut.isCompleted) laidOut.complete();
      _sized();
    };
    _decode = const Utf8Decoder(allowMalformed: true).startChunkedConversion(_ToTerminal(() => terminal));
    notifyListeners();
    // ask for this screen's size, not the 80 x 24 a terminal has before it was on screen
    if (!again) await laidOut.future.timeout(const Duration(milliseconds: 300), onTimeout: () {});
    if (round != _round || locked) return;
    _size = (terminal.viewWidth, terminal.viewHeight);
    final a = await _ask('POST', 'term', json: {'cols': _size!.$1, 'rows': _size!.$2, 'tab': tab}, timeout: const Duration(seconds: 30));
    if (round != _round || locked) return;
    if (a.status != 200) {
      problem = a.status == 0 ? 'Server down: pull the Overview down to try again.' : a.error;
      return notifyListeners();
    }
    _id = '${a.json['id']}';
    _sized(); // it may have changed meanwhile
    _flush();
    _read(_id!, round);
    refresh();
  }

  Future<void> newTab() async {
    final a = await _ask('POST', 'term/tab', json: {}, timeout: const Duration(seconds: 30));
    if (a.status == 200) return show('${a.json['tab']}');
    problem = a.status == 0 ? 'Server down: try again when it answers.' : a.error;
    notifyListeners();
  }

  /// Ends a tab and its shell for good.
  Future<void> close(String tab) async {
    await _ask('DELETE', 'term/tab/$tab', timeout: const Duration(seconds: 15));
    await refresh();
    if (tab != shown) return;
    final next = tabs.where((t) => t.name != tab).firstOrNull;
    await (next == null ? newTab() : show(next.name));
  }

  /// Leaves the shell running on the Pi and only stops watching it (leaving the screen, the app going to the background).
  void pause() => _detach();

  /// Back on the screen: the same tab again.
  Future<void> resume() async {
    if (locked || _id != null) return;
    final tab = shown;
    await (tab == null ? newTab() : show(tab));
  }

  /// Keys the phone keyboard doesn't have, and mouse-wheel turns (tmux and Claude Code scroll on them).
  void send(String text) => _queue(utf8.encode(text));
  void scroll({required bool up}) => send(List.filled(3, wheel(terminal, up: up)).join());

  void holdCtrl() {
    ctrl = !ctrl;
    notifyListeners();
  }

  void _typed(String text) {
    if (ctrl && text.length == 1) {
      text = String.fromCharCode(text.codeUnitAt(0) & 0x1f);
      ctrl = false;
      notifyListeners();
    }
    _queue(utf8.encode(text));
  }

  /// One message once the size has settled: every one makes the Pi draw the whole screen again.
  void _sized() {
    _settle?.cancel();
    _settle = Timer(const Duration(milliseconds: 100), () {
      final now = (terminal.viewWidth, terminal.viewHeight);
      if (_id == null || now == _size) return;
      _size = now;
      _ask('POST', 'term/$_id/size', json: {'cols': now.$1, 'rows': now.$2}, timeout: const Duration(seconds: 15));
    });
  }

  void _detach() {
    final id = _id;
    _id = null;
    _settle?.cancel();
    _round++;
    _out.clear();
    if (id != null) _ask('DELETE', 'term/$id', timeout: const Duration(seconds: 10));
  }

  void _queue(List<int> bytes) {
    _out.addAll(bytes);
    _flush();
  }

  // one request at a time, so keys arrive in order; whatever is typed meanwhile goes together
  Future<void> _flush() async {
    if (_sending) return;
    _sending = true;
    while (_out.isNotEmpty && _id != null && !locked) {
      final chunk = _out.take(8000).toList();
      _out.removeRange(0, chunk.length);
      final a = await _ask('POST', 'term/$_id/input', bytes: chunk, timeout: const Duration(seconds: 15));
      if (a.status != 200) break;
    }
    _sending = false;
  }

  // ask for output again and again; each request waits on the Pi until there is something to show
  Future<void> _read(String id, int round) async {
    var misses = 0;
    while (round == _round) {
      final a = await _ask('GET', 'term/$id/output', timeout: const Duration(seconds: 40));
      if (round != _round) return;
      if (a.status == 200) {
        misses = 0;
        if (a.bytes.isNotEmpty) _decode.add(a.bytes);
      } else if ((a.status == 0 || a.status == 409 || a.status == 502) && ++misses <= 5) {
        await Future<void>.delayed(const Duration(seconds: 1)); // a short gap in the network is not the end
      } else if (a.status == 404 && shown != null) {
        return show(shown!); // the Pi let go of this view (the app slept); the tab itself is still there
      } else {
        break;
      }
    }
    if (round != _round || locked) return;
    _id = null;
    ended = true;
    notifyListeners();
    refresh();
  }

  @override
  void dispose() {
    _detach();
    super.dispose();
  }
}

class _Answer {
  const _Answer(this.status, this.bytes);
  final int status;
  final List<int> bytes;
  Map<String, dynamic> get json {
    try {
      return jsonDecode(utf8.decode(bytes)) as Map<String, dynamic>;
    } catch (_) {
      return const {};
    }
  }

  String get error => '${json['error'] ?? 'That did not work ($status)'}';
}

final _theme = TerminalTheme(
  cursor: accent,
  selection: const Color(0x661D5F6B),
  foreground: ink,
  background: ground,
  black: TerminalThemes.defaultTheme.black,
  white: TerminalThemes.defaultTheme.white,
  red: TerminalThemes.defaultTheme.red,
  green: TerminalThemes.defaultTheme.green,
  yellow: TerminalThemes.defaultTheme.yellow,
  blue: TerminalThemes.defaultTheme.blue,
  magenta: TerminalThemes.defaultTheme.magenta,
  cyan: TerminalThemes.defaultTheme.cyan,
  brightBlack: TerminalThemes.defaultTheme.brightBlack,
  brightRed: TerminalThemes.defaultTheme.brightRed,
  brightGreen: TerminalThemes.defaultTheme.brightGreen,
  brightYellow: TerminalThemes.defaultTheme.brightYellow,
  brightBlue: TerminalThemes.defaultTheme.brightBlue,
  brightMagenta: TerminalThemes.defaultTheme.brightMagenta,
  brightCyan: TerminalThemes.defaultTheme.brightCyan,
  brightWhite: TerminalThemes.defaultTheme.brightWhite,
  searchHitBackground: TerminalThemes.defaultTheme.searchHitBackground,
  searchHitBackgroundCurrent: TerminalThemes.defaultTheme.searchHitBackgroundCurrent,
  searchHitForeground: TerminalThemes.defaultTheme.searchHitForeground,
);

/// The Terminal tab: the password once, then the tabs, the terminal and the keys a phone keyboard lacks.
class TerminalPane extends StatefulWidget {
  const TerminalPane({super.key, required this.session});
  final ShellSession session;

  @override
  State<TerminalPane> createState() => _TerminalPaneState();
}

class _TerminalPaneState extends State<TerminalPane> {
  final password = TextEditingController();
  String closing = ''; // a tab whose x was pressed once
  bool typing = false; // the password was chosen although the fingerprint is set up
  bool remember = true;

  ShellSession get s => widget.session;

  @override
  void initState() {
    super.initState();
    s.resume();
    // asks for the finger right away, once per visit
    if (s.locked) s.lookForKey().then((_) => mounted && s.locked && s.fingerprint && !s.busy ? s.openWithFingerprint() : null);
  }

  @override
  void dispose() {
    password.dispose();
    s.pause(); // leaving the screen: the shell goes on on the Pi
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: s, builder: (context, _) => s.locked ? _unlock() : _open());

  Future<void> _submit() async {
    await s.open(password.text, remember: remember && s.canFingerprint);
    if (s.locked || !mounted) return;
    password.clear();
    setState(() => typing = false);
  }

  Widget _unlock() => Center(
    child: SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 380),
        child: Tile(
          padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
          child: AutofillGroup(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                Semantics(
                  header: true,
                  child: Text(s.fingerprint && !typing ? 'Unlock the terminal' : 'Enter your password again', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                ),
                const SizedBox(height: 6),
                const Text('The terminal can change anything your user can. It locks after 30 minutes without input; your tabs keep running.', style: small),
                if (!s.fingerprint || typing) ...[
                  const SizedBox(height: 14),
                  PasswordField(
                    controller: password,
                    autofillHints: const [AutofillHints.password],
                    decoration: const InputDecoration(labelText: 'Dashboard password'),
                    onSubmitted: (_) => _submit(),
                  ),
                  if (s.canFingerprint)
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Use my fingerprint next time', style: TextStyle(fontSize: 14)),
                      subtitle: const Text('Your password is not saved.', style: small),
                      value: remember,
                      onChanged: (v) => setState(() => remember = v),
                    ),
                ],
                if (s.problem.isNotEmpty) ...[const SizedBox(height: 10), Text(s.problem, style: small.copyWith(color: bad))],
                const SizedBox(height: 14),
                if (s.fingerprint && !typing) ...[
                  FilledButton.icon(onPressed: s.busy ? null : s.openWithFingerprint, icon: const Icon(LucideIcons.fingerprintPattern, size: 18), label: Text(s.busy ? 'Unlocking' : 'Use fingerprint')),
                  const SizedBox(height: 4),
                  TextButton(onPressed: () => setState(() => typing = true), child: const Text('Use password instead')),
                ] else
                  FilledButton(onPressed: s.busy ? null : _submit, child: Text(s.busy ? 'Unlocking' : 'Unlock')),
              ],
            ),
          ),
        ),
      ),
    ),
  );

  // a phone on its side with the keyboard open has room for little: the row of tabs steps aside
  Widget _open() => LayoutBuilder(builder: (context, box) => _panes(tabs: box.maxHeight > 220));

  Widget _panes({required bool tabs}) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      if (tabs)
        SizedBox(
          height: 48,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            children: [
              for (final t in s.tabs) ...[_tab(t), const SizedBox(width: 6)],
              IconButton(onPressed: s.newTab, tooltip: 'New tab', icon: const Icon(LucideIcons.plus, size: 18)),
            ],
          ),
        ),
      if (closing.isNotEmpty)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
          child: Text('Tap × again to close tab $closing. Its shell ends.', style: small.copyWith(color: warn)),
        ),
      if (s.ended || s.problem.isNotEmpty)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 12, 6),
          child: Row(
            children: [
              Expanded(child: Text(s.problem.isNotEmpty ? s.problem : "This tab's shell has ended.", style: small)),
              TextButton(onPressed: s.newTab, child: const Text('Open a new tab')),
            ],
          ),
        ),
      const Divider(height: 1),
      Expanded(
        child: ColoredBox(
          color: ground,
          child: _Steady(
            // TerminalView takes the screen's padding (the navigation bar, which comes and goes with the keyboard) off its own
            // height: lines lost, and a resize each time
            child: MediaQuery.removePadding(
              context: context,
              removeLeft: true,
              removeTop: true,
              removeRight: true,
              removeBottom: true,
              child: TerminalView(
                s.terminal,
                key: ObjectKey(s.terminal),
                theme: _theme,
                textStyle: const TerminalStyle(fontFamily: 'GeistMono', fontSize: 12.5, fontFamilyFallback: ['TerminalSymbols', 'monospace', 'sans-serif']),
                padding: const EdgeInsets.all(8),
                autofocus: true,
                keyboardType: TextInputType.visiblePassword, // no autocorrect or suggestions in a shell
                deleteDetection: true, // phone keyboards don't send a key for delete
              ),
            ),
          ),
        ),
      ),
      const Divider(height: 1),
      SizedBox(
        height: 52,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          children: [
            _key('Ctrl', s.holdCtrl, semantics: 'Control, then a letter', on: s.ctrl),
            const SizedBox(width: 6),
            for (final (label, code) in const [('Esc', '\x1b'), ('Tab', '\t'), ('⇧Tab', '\x1b[Z'), ('Ctrl+C', '\x03'), ('↑', '\x1b[A'), ('↓', '\x1b[B'), ('←', '\x1b[D'), ('→', '\x1b[C')]) ...[
              _key(label, () => s.send(code), semantics: const {'⇧Tab': 'Shift Tab', '↑': 'Up', '↓': 'Down', '←': 'Left', '→': 'Right'}[label]),
              const SizedBox(width: 6),
            ],
            _key('Paste', () async {
              final text = (await Clipboard.getData(Clipboard.kTextPlain))?.text;
              if (text != null && text.isNotEmpty) s.terminal.paste(text);
            }),
            const SizedBox(width: 6),
            _key('Scroll up', () => s.scroll(up: true)),
            const SizedBox(width: 6),
            _key('Scroll down', () => s.scroll(up: false)),
          ],
        ),
      ),
    ],
  );

  Widget _tab(ShellTab t) {
    final on = t.name == s.shown;
    return Container(
      decoration: BoxDecoration(
        color: on ? raised : null,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: on ? line : Colors.transparent),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(999),
            onTap: on ? null : () => s.show(t.name),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 6, 2, 6),
              child: Text(t.label, style: mono(12, weight: 500, color: on ? ink : muted)),
            ),
          ),
          IconButton(
            visualDensity: VisualDensity.compact,
            tooltip: closing == t.name ? 'Tap again to close tab ${t.name}' : 'Close tab ${t.name}',
            onPressed: () {
              if (closing != t.name) {
                setState(() => closing = t.name);
                Future<void>.delayed(const Duration(seconds: 4), () {
                  if (mounted && closing == t.name) setState(() => closing = '');
                });
                return;
              }
              setState(() => closing = '');
              s.close(t.name);
            },
            icon: Icon(LucideIcons.x, size: 15, color: closing == t.name ? warn : muted),
          ),
        ],
      ),
    );
  }

  Widget _key(String label, VoidCallback run, {String? semantics, bool on = false}) => OutlinedButton(
    onPressed: run,
    style: OutlinedButton.styleFrom(minimumSize: const Size(48, 40), padding: const EdgeInsets.symmetric(horizontal: 12), backgroundColor: on ? accent : null, foregroundColor: on ? ground : null),
    child: Text(label, semanticsLabel: semantics, style: mono(12.5, weight: 500)),
  );
}

/// Keeps its child's size while the room around it changes (the keyboard sliding in) and hands it the new one once, so a
/// terminal is laid out and redrawn once, not at every step. The bottom, where you type, stays in view.
class _Steady extends StatefulWidget {
  const _Steady({required this.child});
  final Widget child;

  @override
  State<_Steady> createState() => _SteadyState();
}

class _SteadyState extends State<_Steady> {
  Size? size;
  Timer? wait;

  @override
  void dispose() {
    wait?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final room = box.biggest;
      size ??= room;
      wait?.cancel();
      if (room != size) wait = Timer(const Duration(milliseconds: 250), () => mounted ? setState(() => size = room) : null);
      return ClipRect(
        child: OverflowBox(
          alignment: Alignment.bottomLeft,
          minWidth: size!.width,
          maxWidth: size!.width,
          minHeight: size!.height,
          maxHeight: size!.height,
          child: widget.child,
        ),
      );
    },
  );
}
