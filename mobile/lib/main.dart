import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:url_launcher/url_launcher.dart';

import 'homelab.dart';
import 'theme.dart';

void main() => runApp(const HomelabApp());

class HomelabApp extends StatelessWidget {
  const HomelabApp({super.key, this.home = const Start()});
  final Widget home;

  @override
  Widget build(BuildContext context) => MaterialApp(title: 'homelab', theme: theme, debugShowCheckedModeBanner: false, home: home);
}

const _store = FlutterSecureStorage();

/// Reads the saved address and token, then shows the sign-in screen or the dashboard.
class Start extends StatefulWidget {
  const Start({super.key});

  @override
  State<Start> createState() => _StartState();
}

class _StartState extends State<Start> {
  Api? api;
  String server = '';
  bool ready = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    Map<String, String> saved = {};
    try {
      saved = await _store.readAll();
    } catch (_) {
      // unreadable storage (for example after restoring the phone): sign in again
    }
    server = saved['server'] ?? '';
    final uri = serverUri(server);
    setState(() {
      if (uri != null && saved['token'] != null) api = Api(uri, token: saved['token']);
      ready = true;
    });
  }

  Future<void> _signedIn(Api signed, String typed) async {
    await _store.write(key: 'server', value: typed);
    await _store.write(key: 'token', value: signed.token);
    setState(() {
      server = typed;
      api = signed;
    });
  }

  Future<void> _signOut() async {
    await _store.delete(key: 'token');
    setState(() => api = null);
  }

  @override
  Widget build(BuildContext context) {
    if (!ready) return const Scaffold();
    final current = api;
    return current == null ? SignIn(server: server, onSignedIn: _signedIn) : Dashboard(api: current, onSignOut: _signOut);
  }
}

class SignIn extends StatefulWidget {
  const SignIn({super.key, required this.server, required this.onSignedIn});
  final String server;
  final Future<void> Function(Api, String) onSignedIn;

  @override
  State<SignIn> createState() => _SignInState();
}

class _SignInState extends State<SignIn> {
  late final address = TextEditingController(text: widget.server);
  final password = TextEditingController();
  String error = '';
  bool busy = false;

  @override
  void dispose() {
    address.dispose();
    password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final uri = serverUri(address.text);
    if (uri == null) return setState(() => error = 'Enter the server address, for example the Pi\'s Tailscale name');
    setState(() {
      busy = true;
      error = '';
    });
    try {
      final api = Api(uri);
      await api.login(password.text);
      await widget.onSignedIn(api, address.text.trim());
    } on ApiError catch (e) {
      if (mounted) setState(() => error = e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  InputDecoration _field(String label) => InputDecoration(labelText: label, border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)));

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Center(
            child: ListView(shrinkWrap: true, padding: const EdgeInsets.all(24), children: [
              const Text('homelab', style: TextStyle(fontSize: 30, fontWeight: FontWeight.w600)),
              const SizedBox(height: 20),
              TextField(controller: address, keyboardType: TextInputType.url, autocorrect: false, decoration: _field('Server address')),
              const SizedBox(height: 12),
              TextField(controller: password, obscureText: true, onSubmitted: (_) => _submit(), decoration: _field('Password')),
              if (error.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Text(error, style: const TextStyle(color: bad))),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: busy ? null : _submit,
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                child: Text(busy ? 'Checking' : 'Sign in'),
              ),
            ]),
          ),
        ),
      );
}

const _tabs = ['Health', 'Apps', 'Sessions', 'Home'];

class Dashboard extends StatefulWidget {
  const Dashboard({super.key, required this.api, required this.onSignOut, this.every = const Duration(seconds: 5)});
  final Api api;
  final VoidCallback onSignOut;
  final Duration every;

  @override
  State<Dashboard> createState() => _DashboardState();
}

class _DashboardState extends State<Dashboard> with WidgetsBindingObserver {
  Snapshot? data;
  String error = '';
  String busy = '';
  int tab = 0;
  Timer? timer;
  bool visible = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _refresh();
    timer = Timer.periodic(widget.every, (_) {
      if (visible) _refresh(); // nothing is asked of the Pi while the app is in the background
    });
  }

  @override
  void dispose() {
    timer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    visible = state == AppLifecycleState.resumed;
    if (visible) _refresh();
  }

  bool _loading = false;
  Future<void> _refresh() async {
    if (_loading) return;
    _loading = true;
    try {
      final next = await widget.api.snapshot();
      if (mounted) {
        setState(() {
          data = next;
          error = '';
        });
      }
    } on LoggedOut {
      widget.onSignOut();
    } on ApiError catch (e) {
      if (mounted) setState(() => error = e.message);
    } finally {
      _loading = false;
    }
  }

  void _say(String text) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  /// Stopping and restarting interrupt something, so they are confirmed first.
  Future<void> _act(String action, [String? target, String? confirm]) async {
    if (confirm != null) {
      final yes = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          backgroundColor: panel,
          title: Text('$confirm?'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(confirm)),
          ],
        ),
      );
      if (yes != true) return;
    }
    setState(() => busy = '$action ${target ?? ''}');
    try {
      await widget.api.action(action, target);
      await _refresh();
    } on LoggedOut {
      widget.onSignOut();
    } on ApiError catch (e) {
      if (mounted) _say(e.message);
    } finally {
      if (mounted) setState(() => busy = '');
    }
  }

  Future<void> _logs(App app) async {
    try {
      final reply = await widget.api.action('app.logs', app.id);
      if (!mounted) return;
      await Navigator.push(
        context,
        MaterialPageRoute<void>(
          builder: (_) => Scaffold(
            appBar: AppBar(title: Text('Logs of ${app.name}'), backgroundColor: ground),
            body: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: SelectableText('${reply['logs']}', style: const TextStyle(fontFamily: 'monospace', fontSize: 11, color: muted)),
            ),
          ),
        ),
      );
    } on LoggedOut {
      widget.onSignOut();
    } on ApiError catch (e) {
      if (mounted) _say(e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = data;
    if (d == null) {
      return Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(error.isEmpty ? 'Reading the Pi' : error, textAlign: TextAlign.center, style: const TextStyle(color: muted)),
              const SizedBox(height: 16),
              TextButton(onPressed: widget.onSignOut, child: const Text('Change server or sign out')),
            ]),
          ),
        ),
      );
    }
    final allWell = error.isEmpty && d.status == 'All apps are running';
    final titles = [('Live server', 'status'), ('App', 'overview'), ('${size(d.freeMb)} free for', 'sessions'), ('Open', 'an app')];
    final (lead, strong) = titles[tab];

    return Scaffold(
      body: DecoratedBox(
        decoration: const BoxDecoration(
          gradient: RadialGradient(center: Alignment(-0.85, -1.1), radius: 0.9, colors: [Color(0x4D9696D7), Color(0x00090B09)]),
        ),
        child: SafeArea(
          bottom: false,
          child: RefreshIndicator(
            onRefresh: _refresh,
            child: ListView(
              key: ValueKey(tab),
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
              children: [
                const Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                  Text('homelab', style: TextStyle(fontWeight: FontWeight.w600)),
                  Text('Welcome back, Archit', style: TextStyle(color: muted, fontSize: 12)),
                ]),
                const SizedBox(height: 14),
                Row(children: [
                  Container(width: 8, height: 8, decoration: BoxDecoration(shape: BoxShape.circle, color: allWell ? ok : warm)),
                  const SizedBox(width: 8),
                  Expanded(child: Text(error.isEmpty ? d.status : 'Showing the last reading. $error', style: const TextStyle(color: muted, fontSize: 12))),
                ]),
                const SizedBox(height: 8),
                Semantics(
                  header: true,
                  child: Text.rich(
                    TextSpan(text: '$lead ', style: const TextStyle(color: Color(0xFFA9A9B6)), children: [TextSpan(text: strong, style: const TextStyle(color: ink))]),
                    style: const TextStyle(fontSize: 30, height: 1.1, fontWeight: FontWeight.w600),
                  ),
                ),
                const SizedBox(height: 16),
                ...switch (tab) { 0 => _health(d), 1 => _apps(d), 2 => _sessions(d), _ => _links(d) },
              ],
            ),
          ),
        ),
      ),
      bottomNavigationBar: Container(
        decoration: const BoxDecoration(color: side, border: Border(top: BorderSide(color: line))),
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
        child: SafeArea(
          top: false,
          child: Row(children: [
            for (final (i, label) in _tabs.indexed)
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 3),
                  child: Semantics(
                    selected: i == tab,
                    child: TextButton(
                      onPressed: () => setState(() => tab = i),
                      style: TextButton.styleFrom(
                        minimumSize: const Size(0, 52),
                        padding: EdgeInsets.zero,
                        foregroundColor: i == tab ? ink : muted,
                        backgroundColor: i == tab ? raised : Colors.transparent,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: i == tab ? edge : Colors.transparent)),
                      ),
                      child: Text(label),
                    ),
                  ),
                ),
              ),
          ]),
        ),
      ),
    );
  }

  List<Widget> _health(Snapshot d) => [
        _Card(
          padding: EdgeInsets.zero,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 18, 18, 0),
              child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Container(width: 2, height: 44, color: accent),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const Text('Memory free', style: TextStyle(color: muted, fontSize: 12)),
                    Text(size(d.freeMb), style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w600, height: 1.2)),
                  ]),
                ),
                _Pill(d.lowMemory ? 'Low' : 'Room for more', good: !d.lowMemory),
              ]),
            ),
            const SizedBox(height: 8),
            ExcludeSemantics(child: SizedBox(height: 70, child: CustomPaint(painter: _Trend(d.memoryTrend)))),
          ]),
        ),
        Row(children: [
          Expanded(child: _reading('Temperature', '${d.tempC} °C', d.tempC < 60 ? 'Cool' : 'Hot', d.tempC < 60)),
          const SizedBox(width: 12),
          Expanded(child: _reading('Storage used', '${d.diskUsedPct}%', d.diskErrors == 0 ? 'No disk errors' : '${d.diskErrors} disk errors', d.diskErrors == 0)),
        ]),
        for (final a in d.alerts.take(3))
          _Card(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(a.text, style: TextStyle(color: a.attention ? warm : ink)),
              Text(when(a.at), style: const TextStyle(color: muted, fontSize: 12)),
            ]),
          ),
        FilledButton(
          onPressed: d.backupRunning || busy.isNotEmpty ? null : () => _act('backup.run'),
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
          child: Text(d.backupRunning ? 'Backing up' : 'Run backup', style: const TextStyle(fontWeight: FontWeight.w600)),
        ),
        const SizedBox(height: 8),
        Text('Last backup: ${when(d.backupAt)}${d.backupAt != null && !d.backupOk ? ' (with errors)' : ''}', textAlign: TextAlign.center, style: const TextStyle(color: muted, fontSize: 12)),
      ];

  Widget _reading(String label, String value, String note, bool good) => _Card(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: const TextStyle(color: muted, fontSize: 12)),
          Text(value, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600)),
          Text(note, style: TextStyle(color: good ? ok : bad, fontSize: 12)),
        ]),
      );

  List<Widget> _apps(Snapshot d) => [
        _Card(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Column(children: [
            for (final a in d.apps)
              _Line(
                name: a.name,
                state: a.running ? '${a.state[0].toUpperCase()}${a.state.substring(1)}, ${size(a.memMb)}' : 'Stopped',
                color: a.state == 'running' ? ok : a.state == 'unhealthy' ? warm : bad,
                action: a.state == 'stopped' ? 'Start' : 'Restart',
                onPressed: busy.isNotEmpty || (a.running && a.protected)
                    ? null
                    : () => a.state == 'stopped' ? _act('app.start', a.id) : _act('app.restart', a.id, 'Restart ${a.name}'),
                menu: {
                  'Logs': () => _logs(a),
                  if (a.running && !a.protected) 'Stop': () => _act('app.stop', a.id, 'Stop ${a.name}'),
                },
              ),
          ]),
        ),
      ];

  List<Widget> _sessions(Snapshot d) => [
        _Card(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Column(children: [
            for (final s in d.sessions)
              _Line(
                name: s.name,
                state: s.starting ? 'Starting or retrying' : s.running ? 'Running, ${size(s.memMb)}' : 'Stopped',
                color: s.starting ? warm : s.running ? ok : muted,
                action: s.running ? 'Stop' : 'Start',
                onPressed: busy.isNotEmpty ? null : () => s.running ? _act('session.stop', s.name, 'Stop ${s.name}') : _act('session.start', s.name),
              ),
          ]),
        ),
      ];

  List<Widget> _links(Snapshot d) => [
        for (final a in d.apps.where((a) => a.port != null))
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: OutlinedButton(
              onPressed: () async {
                final url = widget.api.server.replace(scheme: 'http', port: a.port, path: '/');
                if (!await launchUrl(url, mode: LaunchMode.externalApplication) && mounted) _say('No app can open $url');
              },
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(72), side: const BorderSide(color: line), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))),
              child: Text('Open ${a.name}', style: const TextStyle(fontSize: 16)),
            ),
          ),
        const SizedBox(height: 12),
        TextButton(onPressed: widget.onSignOut, child: const Text('Sign out')),
      ];
}

class _Card extends StatelessWidget {
  const _Card({required this.child, this.padding = const EdgeInsets.all(14)});
  final Widget child;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(bottom: 14),
        padding: padding,
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(color: panel, border: Border.all(color: line), borderRadius: BorderRadius.circular(18)),
        child: child,
      );
}

class _Pill extends StatelessWidget {
  const _Pill(this.text, {required this.good});
  final String text;
  final bool good;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
        decoration: BoxDecoration(color: good ? okBg : badBg, borderRadius: BorderRadius.circular(20)),
        child: Text(text, style: TextStyle(color: good ? ok : bad, fontSize: 12)),
      );
}

class _Line extends StatelessWidget {
  const _Line({required this.name, required this.state, required this.color, required this.action, required this.onPressed, this.menu});
  final String name, state, action;
  final Color color;
  final VoidCallback? onPressed;
  final Map<String, VoidCallback>? menu;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Row(children: [
          CircleAvatar(radius: 17, backgroundColor: raised, foregroundColor: ink, child: Text(name[0].toUpperCase())),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(name, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w500)),
              Text(state, style: TextStyle(color: color, fontSize: 12)),
            ]),
          ),
          const SizedBox(width: 8),
          OutlinedButton(
            onPressed: onPressed,
            style: OutlinedButton.styleFrom(minimumSize: const Size(86, 46), backgroundColor: raised, side: const BorderSide(color: edge), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
            child: Text(action, semanticsLabel: '$action $name'),
          ),
          if (menu != null)
            PopupMenuButton<String>(
              tooltip: 'More for $name',
              color: raised,
              onSelected: (k) => menu![k]!(),
              itemBuilder: (_) => [for (final k in menu!.keys) PopupMenuItem(value: k, child: Text(k))],
            ),
        ]),
      );
}

class _Trend extends CustomPainter {
  const _Trend(this.values);
  final List<double> values;

  @override
  void paint(Canvas canvas, Size size) {
    if (values.length < 2) return; // history is empty right after the Pi restarts
    final low = values.reduce((a, b) => a < b ? a : b);
    final high = values.reduce((a, b) => a > b ? a : b);
    final path = Path();
    for (final (i, v) in values.indexed) {
      final x = i * size.width / (values.length - 1);
      final y = size.height * 0.85 - (v - low) / (high == low ? 1 : high - low) * size.height * 0.7;
      i == 0 ? path.moveTo(x, y) : path.lineTo(x, y);
    }
    final fill = Path.from(path)
      ..lineTo(size.width, size.height)
      ..lineTo(0, size.height)
      ..close();
    canvas.drawPath(fill, Paint()..color = accent.withValues(alpha: 0.14));
    canvas.drawPath(
        path,
        Paint()
          ..color = accent
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6);
  }

  @override
  bool shouldRepaint(_Trend old) => old.values != values;
}
