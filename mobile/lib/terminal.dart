// The phone's terminal: the same tabs as the web terminal (pi/userd.py keeps each one in tmux on the Pi), so closing the
// app, switching screens or locking only detaches. Shown through xterm.dart; bytes go to and from web/app/api/shell.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:xterm/xterm.dart';

import 'homelab.dart';
import 'theme.dart';

/// One open tab on the Pi: its number, what runs in it now, and where.
class ShellTab {
  ShellTab.fromJson(Map<String, dynamic> j) : name = '${j['name']}', command = '${j['command'] ?? ''}', where = '${j['where'] ?? ''}';
  final String name, command, where;

  /// The program running in it, unless that's just the shell.
  String get label => command.isNotEmpty && !const {'bash', 'sh', 'zsh', 'tmux'}.contains(command) ? '$name · $command' : '$name · $where';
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
  Terminal terminal = Terminal(maxLines: 5000);

  String? _id; // this phone's view of the shown tab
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

  /// The dashboard password again: the terminal can change anything your user can.
  Future<void> open(String password) async {
    busy = true;
    problem = '';
    notifyListeners();
    final a = await _ask('POST', 'unlock', json: {'password': password}, timeout: const Duration(seconds: 20));
    busy = false;
    if (a.status != 200) {
      problem = a.status == 0 ? 'Server down: try again when it answers.' : a.error;
      return notifyListeners();
    }
    unlock = '${a.json['token']}';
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
    shown = tab;
    ended = false;
    problem = '';
    terminal = Terminal(maxLines: 5000);
    terminal.onOutput = (text) => _queue(utf8.encode(text));
    terminal.onResize = (cols, rows, _, _) {
      final id = _id;
      if (id != null) _ask('POST', 'term/$id/size', json: {'cols': cols, 'rows': rows}, timeout: const Duration(seconds: 15));
    };
    _decode = const Utf8Decoder(allowMalformed: true).startChunkedConversion(_ToTerminal(() => terminal));
    notifyListeners();
    final a = await _ask('POST', 'term', json: {'cols': terminal.viewWidth, 'rows': terminal.viewHeight, 'tab': tab}, timeout: const Duration(seconds: 30));
    if (round != _round || locked) return;
    if (a.status != 200) {
      problem = a.status == 0 ? 'Server down: pull the Overview down to try again.' : a.error;
      return notifyListeners();
    }
    _id = '${a.json['id']}';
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
  void scroll({required bool up}) => send(List.filled(3, '\x1b[<${up ? 64 : 65};${(terminal.viewWidth / 2).ceil()};${(terminal.viewHeight / 2).ceil()}M').join());

  void _detach() {
    final id = _id;
    _id = null;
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

  ShellSession get s => widget.session;

  @override
  void initState() {
    super.initState();
    s.resume();
  }

  @override
  void dispose() {
    password.dispose();
    s.pause(); // leaving the screen: the shell goes on on the Pi
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: s, builder: (context, _) => s.locked ? _unlock() : _open());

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
                  child: const Text('Enter your password again', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                ),
                const SizedBox(height: 6),
                const Text('The terminal can change anything your user can. It locks after 30 minutes without input; your tabs keep running.', style: small),
                const SizedBox(height: 14),
                TextField(
                  controller: password,
                  obscureText: true,
                  autofillHints: const [AutofillHints.password],
                  decoration: const InputDecoration(labelText: 'Dashboard password'),
                  onSubmitted: (_) => s.open(password.text),
                ),
                if (s.problem.isNotEmpty) ...[const SizedBox(height: 10), Text(s.problem, style: small.copyWith(color: bad))],
                const SizedBox(height: 14),
                FilledButton(
                  onPressed: s.busy
                      ? null
                      : () async {
                          await s.open(password.text);
                          if (!s.locked) password.clear();
                        },
                  child: Text(s.busy ? 'Unlocking' : 'Unlock'),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );

  Widget _open() => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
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
          child: TerminalView(
            s.terminal,
            key: ObjectKey(s.terminal),
            theme: _theme,
            textStyle: const TerminalStyle(fontFamily: 'GeistMono', fontSize: 12.5),
            padding: const EdgeInsets.all(8),
            autofocus: true,
            keyboardType: TextInputType.visiblePassword, // no autocorrect or suggestions in a shell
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
            for (final (label, code) in const [('Esc', '\x1b'), ('Tab', '\t'), ('Ctrl+C', '\x03'), ('Ctrl+D', '\x04'), ('↑', '\x1b[A'), ('↓', '\x1b[B'), ('←', '\x1b[D'), ('→', '\x1b[C')]) ...[
              _key(label, () => s.send(code), semantics: const {'↑': 'Up', '↓': 'Down', '←': 'Left', '→': 'Right'}[label]),
              const SizedBox(width: 6),
            ],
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

  Widget _key(String label, VoidCallback run, {String? semantics}) => OutlinedButton(
    onPressed: run,
    style: OutlinedButton.styleFrom(minimumSize: const Size(48, 40), padding: const EdgeInsets.symmetric(horizontal: 12)),
    child: Text(label, semanticsLabel: semantics, style: mono(12.5, weight: 500)),
  );
}
