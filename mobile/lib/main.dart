import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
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

/// The home-screen widget (android HomelabWidget.kt). Quiet when there is none (tests, other platforms).
const _widget = MethodChannel('homelab/widget');
Future<void> _widgetCall(String method, [Map<String, String>? args]) async {
  try {
    await _widget.invokeMethod(method, args);
  } catch (_) {}
}

/// Reads the saved address and token, then shows the sign-in screen or the dashboard.
class Start extends StatefulWidget {
  const Start({super.key});

  @override
  State<Start> createState() => _StartState();
}

class _StartState extends State<Start> {
  Api? api;
  String server = '';
  AccessToken access = const AccessToken('', '');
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
    access = AccessToken(saved['accessId'] ?? '', saved['accessSecret'] ?? '');
    final uri = serverUri(server);
    setState(() {
      if (uri != null && saved['token'] != null) api = Api(uri, token: saved['token'], access: access);
      ready = true;
    });
  }

  Future<void> _signedIn(Api signed, String typed) async {
    await _store.write(key: 'server', value: typed);
    await _store.write(key: 'token', value: signed.token);
    await _store.write(key: 'accessId', value: signed.access?.id ?? '');
    await _store.write(key: 'accessSecret', value: signed.access?.secret ?? '');
    setState(() {
      server = typed;
      access = signed.access ?? const AccessToken('', '');
      api = signed;
    });
  }

  Future<void> _signOut() async {
    await _store.delete(key: 'token');
    await _store.delete(key: 'widgetKey');
    await _widgetCall('clear');
    setState(() => api = null);
  }

  @override
  Widget build(BuildContext context) {
    if (!ready) return const Scaffold();
    final current = api;
    return current == null ? SignIn(server: server, access: access, onSignedIn: _signedIn) : Dashboard(api: current, onSignOut: _signOut);
  }
}

class SignIn extends StatefulWidget {
  const SignIn({super.key, required this.server, this.access = const AccessToken('', ''), required this.onSignedIn});
  final String server;
  final AccessToken access;
  final Future<void> Function(Api, String) onSignedIn;

  @override
  State<SignIn> createState() => _SignInState();
}

class _SignInState extends State<SignIn> {
  late final address = TextEditingController(text: widget.server);
  final password = TextEditingController();
  late final accessId = TextEditingController(text: widget.access.id);
  late final accessSecret = TextEditingController(text: widget.access.secret);
  late bool showAccess = widget.access.isSet;
  final code = TextEditingController();
  bool needCode = false; // the server asks for an authenticator code too
  String error = '';
  bool busy = false;
  bool reveal = false;

  @override
  void dispose() {
    address.dispose();
    password.dispose();
    accessId.dispose();
    accessSecret.dispose();
    code.dispose();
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
      final api = Api(uri, access: AccessToken(accessId.text.trim(), accessSecret.text.trim()));
      if (!needCode && await api.needsCode()) {
        if (mounted) {
          setState(() {
            needCode = true;
            error = 'Enter the 6-digit code from your authenticator app.';
          });
        }
        return;
      }
      await api.login(password.text, code.text.trim());
      await widget.onSignedIn(api, address.text.trim());
    } on ServerDown {
      if (mounted) setState(() => error = 'Server down: nothing answered at ${uri.host}. Is Tailscale on?');
    } on ApiError catch (e) {
      if (mounted) setState(() => error = e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  InputDecoration _field(String label, IconData icon, {Widget? suffix}) => InputDecoration(
        labelText: label,
        prefixIcon: Icon(icon, size: 18, color: muted),
        suffixIcon: suffix,
        filled: true,
        fillColor: panel,
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: line)),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: accent)),
      );

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Center(
            child: _Narrow(
              child: ListView(shrinkWrap: true, padding: const EdgeInsets.all(24), children: [
                const Row(children: [Icon(LucideIcons.server, size: 22), SizedBox(width: 10), Text('homelab', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w600))]),
                const SizedBox(height: 6),
                const Text('Sign in to your home server. It is only reachable over Tailscale.', style: TextStyle(color: muted)),
                const SizedBox(height: 24),
                TextField(controller: address, keyboardType: TextInputType.url, autocorrect: false, decoration: _field('Server address', LucideIcons.globe)),
                const SizedBox(height: 12),
                TextField(
                  controller: password,
                  obscureText: !reveal,
                  enableSuggestions: false,
                  autocorrect: false,
                  onChanged: (_) => error.isNotEmpty ? setState(() => error = '') : null,
                  onSubmitted: (_) => _submit(),
                  decoration: _field('Password', LucideIcons.lock,
                      suffix: IconButton(
                          tooltip: reveal ? 'Hide password' : 'Show password',
                          onPressed: () => setState(() => reveal = !reveal),
                          icon: Icon(reveal ? LucideIcons.eyeOff : LucideIcons.eye, size: 18, color: muted))),
                ),
                _Reveal(
                  show: needCode,
                  child: Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: TextField(
                      controller: code,
                      keyboardType: TextInputType.number,
                      autofillHints: const [AutofillHints.oneTimeCode],
                      autocorrect: false,
                      enableSuggestions: false,
                      onChanged: (_) => error.isNotEmpty ? setState(() => error = '') : null,
                      onSubmitted: (_) => _submit(),
                      decoration: _field('Authenticator code (or a backup code)', LucideIcons.shieldCheck),
                    ),
                  ),
                ),
                // a public address behind Cloudflare Access needs a service token (the app can't use Access's sign-in page)
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    onPressed: () => setState(() => showAccess = !showAccess),
                    style: TextButton.styleFrom(foregroundColor: muted, padding: const EdgeInsets.symmetric(horizontal: 4), minimumSize: const Size(44, 44)),
                    icon: Icon(showAccess ? LucideIcons.chevronDown : LucideIcons.chevronRight, size: 16),
                    label: const Text('Cloudflare Access (public address)'),
                  ),
                ),
                _Reveal(
                  show: showAccess,
                  child: Column(children: [
                    TextField(controller: accessId, autocorrect: false, enableSuggestions: false, decoration: _field('Service token client ID', LucideIcons.idCard)),
                    const SizedBox(height: 12),
                    TextField(controller: accessSecret, obscureText: true, autocorrect: false, enableSuggestions: false, decoration: _field('Service token client secret', LucideIcons.keyRound)),
                    const Padding(
                      padding: EdgeInsets.only(top: 8),
                      child: Text('Only for a public address protected by Cloudflare Access. Leave empty on Tailscale.', style: TextStyle(color: muted, fontSize: 12)),
                    ),
                  ]),
                ),
                _Reveal(show: error.isNotEmpty, child: Padding(padding: const EdgeInsets.only(top: 12), child: Text(error, style: const TextStyle(color: bad)))),
                const SizedBox(height: 18),
                FilledButton.icon(
                  onPressed: busy ? null : _submit,
                  style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
                  icon: busy ? const _Spinner(color: ground) : const Icon(LucideIcons.logIn, size: 18),
                  label: Text(busy ? 'Checking' : 'Sign in', style: const TextStyle(fontWeight: FontWeight.w600)),
                ),
              ]),
            ),
          ),
        ),
      );
}

const _tabs = [('Overview', LucideIcons.layoutGrid), ('Apps', LucideIcons.box), ('Sessions', LucideIcons.bot), ('Alerts', LucideIcons.bell)];

/// Each app keeps one colour, whatever else is running, so the memory bar never repaints the wrong app.
const _palette = [accent, Color(0xFFD58CF0), Color(0xFF5AB8FF), Color(0xFF4FD6CF)];
const _other = Color(0xFF6C6C7C);

Map<String, Color> _colours(List<App> apps) {
  final ids = [for (final a in apps) a.id]..sort();
  return {for (final (i, id) in ids.indexed) id: _palette[i % _palette.length]};
}

/// How many 5-second readings the live memory graph keeps: six minutes.
const _keep = 72;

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
  bool down = false; // nothing answered: the Pi, Tailscale or the dashboard server is down
  DateTime? downSince;
  DateTime? tried;
  String busy = '';
  int tab = 0;
  Timer? timer;
  bool visible = true;
  bool navHidden = false; // the floating tab bar tucks away while scrolling down
  int beats = 0; // one per fresh reading: the Live light sends out a ring each time
  DateTime _widgetAt = DateTime(2000); // when the home-screen widget was last asked to read again
  bool _widgetSet = false;
  final live = <double>[]; // free memory at every reading, for a graph that moves between the Pi's minute readings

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
  bool _again = false; // a refresh was asked for while one was running: run another when it ends

  Future<void> _refresh() async {
    if (_loading) {
      _again = true; // a reading started before an action must not be the last word on it
      return;
    }
    _loading = true;
    _again = false;
    tried = DateTime.now();
    try {
      final next = await widget.api.snapshot();
      if (mounted) {
        setState(() {
          data = next;
          error = '';
          down = false;
          downSince = null;
          beats++;
          live.add(next.freeMb.toDouble()); // free memory, the same measure as the Pi's minute history
          if (live.length > _keep) live.removeAt(0);
        });
        unawaited(_feedWidget());
      }
    } on LoggedOut {
      widget.onSignOut();
    } on ServerDown catch (e) {
      if (mounted) {
        setState(() {
          error = e.message;
          down = true;
          downSince ??= DateTime.now();
        });
      }
    } on ApiError catch (e) {
      if (mounted) setState(() => error = e.message);
    } finally {
      _loading = false;
      if (_again && mounted) unawaited(_refresh());
    }
  }

  /// Gives the home-screen widget its read-only key once, then asks it to read again at most once a minute.
  Future<void> _feedWidget() async {
    if (!_widgetSet) {
      _widgetSet = true;
      var key = await _store.read(key: 'widgetKey').catchError((_) => null);
      if (key == null) {
        try {
          key = await widget.api.widgetKey();
          await _store.write(key: 'widgetKey', value: key);
        } catch (_) {
          _widgetSet = false; // the dashboard may not have widget keys yet (or no answer): try again later
          return;
        }
      }
      await _widgetCall('configure', {
        'server': widget.api.server.toString(),
        'key': key,
        'accessId': widget.api.access?.id ?? '',
        'accessSecret': widget.api.access?.secret ?? '',
      });
      _widgetAt = DateTime.now();
      return;
    }
    if (DateTime.now().difference(_widgetAt) < const Duration(minutes: 1)) return;
    _widgetAt = DateTime.now();
    await _widgetCall('update');
  }

  void _say(String text) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text), behavior: SnackBarBehavior.floating));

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
    HapticFeedback.lightImpact();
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

  Future<void> _open(App app) async {
    // its public address when it has one, else the port on the Pi (Tailscale)
    final url = app.url != null ? Uri.parse(app.url!) : widget.api.server.replace(scheme: 'http', port: app.port, path: '/');
    if (!await launchUrl(url, mode: LaunchMode.externalApplication) && mounted) _say('No app can open $url');
  }

  void _go(int i) {
    if (i == tab) return;
    HapticFeedback.selectionClick();
    setState(() {
      tab = i;
      navHidden = false;
    });
  }

  String _clock(DateTime t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';

  /// Pull-to-refresh works on every screen, including "Server down": pulling asks the Pi again straight away.
  Widget _pullable(List<Widget> children, {Key? key}) => Builder(
        key: key,
        builder: (context) => RefreshIndicator(
          onRefresh: _refresh,
          color: ink,
          backgroundColor: raised,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: EdgeInsets.fromLTRB(20, 14, 20, 28 + MediaQuery.paddingOf(context).bottom),
            children: children,
          ),
        ),
      );

  bool _scrolled(UserScrollNotification n) {
    if (MediaQuery.disableAnimationsOf(context)) return false; // keep the bar still when animations are off
    final hide = n.direction == ScrollDirection.reverse ? true : n.direction == ScrollDirection.forward ? false : navHidden;
    if (hide != navHidden) setState(() => navHidden = hide);
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final d = data;
    if (d == null) return Scaffold(body: SafeArea(child: _Narrow(child: _pullable(_waiting()))));

    final pages = [_overview, _apps, _sessions, _alerts];
    final still = MediaQuery.disableAnimationsOf(context);
    return Scaffold(
      extendBody: true, // the tab bar floats over the content
      body: DecoratedBox(
        decoration: const BoxDecoration(gradient: RadialGradient(center: Alignment(-0.9, -1.1), radius: 0.8, colors: [Color(0x339696D7), Color(0x00090B09)])),
        child: SafeArea(
          bottom: false,
          child: _Narrow(
            child: NotificationListener<UserScrollNotification>(
              onNotification: _scrolled,
              child: _Switch(
                child: _pullable(key: ValueKey(tab), [
                  _top(d),
                  _Reveal(show: down, child: down ? _downBanner() : const SizedBox.shrink()),
                  // a stale reading is dimmed, so it never passes for a live one
                  AnimatedOpacity(
                    opacity: down ? 0.5 : 1,
                    duration: still ? Duration.zero : const Duration(milliseconds: 300),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: pages[tab](d)),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ),
      bottomNavigationBar: AnimatedSlide(
        offset: navHidden ? const Offset(0, 1.4) : Offset.zero,
        duration: Duration(milliseconds: navHidden ? 200 : 300),
        curve: navHidden ? Curves.easeInCubic : Curves.easeOutCubic,
        child: _TabBar(index: tab, onTap: _go, badges: [0, d.apps.where((a) => a.state != 'running').length, 0, d.alerts.where((a) => a.attention).length]),
      ),
    );
  }

  List<Widget> _waiting() {
    final host = widget.api.server.host;
    final h = MediaQuery.sizeOf(context).height;
    return [
      SizedBox(height: h * 0.22),
      if (error.isEmpty) ...[
        const Center(child: _Spinner(size: 22)),
        const SizedBox(height: 16),
        const Text('Reading the Pi', textAlign: TextAlign.center, style: TextStyle(color: muted)),
      ] else ...[
        Icon(down ? LucideIcons.serverOff : LucideIcons.triangleAlert, size: 34, color: warm),
        const SizedBox(height: 16),
        Text(down ? 'Server down' : 'Something went wrong', textAlign: TextAlign.center, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600)),
        const SizedBox(height: 8),
        Text(
          down ? 'Nothing answered at $host. Check that the Pi is on and Tailscale is connected.' : error,
          textAlign: TextAlign.center,
          style: const TextStyle(color: muted, height: 1.4),
        ),
        const SizedBox(height: 6),
        Text('Pull down to try again. It also retries every ${widget.every.inSeconds} seconds${tried == null ? '' : ', last at ${_clock(tried!)}'}.',
            textAlign: TextAlign.center, style: const TextStyle(color: muted, fontSize: 12)),
        const SizedBox(height: 20),
        Center(
          child: OutlinedButton.icon(
            onPressed: _refresh,
            style: _outline,
            icon: const Icon(LucideIcons.refreshCw, size: 16),
            label: const Text('Try again'),
          ),
        ),
      ],
      const SizedBox(height: 12),
      Center(child: TextButton.icon(onPressed: widget.onSignOut, icon: const Icon(LucideIcons.logOut, size: 16), label: const Text('Change server or sign out'))),
    ];
  }

  Widget _top(Snapshot d) {
    final wrong = d.apps.where((a) => a.state != 'running').length;
    return Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: Row(children: [
        const Icon(LucideIcons.server, size: 17),
        const SizedBox(width: 8),
        const Text('homelab', style: TextStyle(fontWeight: FontWeight.w600)),
        const Spacer(),
        _Dot(color: down ? bad : wrong > 0 ? warm : ok, pulse: d.backupRunning, beat: down ? null : beats),
        const SizedBox(width: 8),
        Text(down ? 'Offline' : 'Live', style: const TextStyle(color: muted, fontSize: 12)),
      ]),
    );
  }

  Widget _downBanner() => Container(
        margin: const EdgeInsets.only(bottom: 16),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(color: badBg, borderRadius: BorderRadius.circular(12)),
        child: Row(children: [
          const Icon(LucideIcons.serverOff, size: 16, color: bad),
          const SizedBox(width: 10),
          Expanded(child: Text('Server down since ${_clock(downSince!)}. Showing the last reading; pull to retry.', style: const TextStyle(color: bad, fontSize: 13))),
        ]),
      );

  Widget _title(String text, String sub) => Padding(
        padding: const EdgeInsets.only(bottom: 18),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Semantics(header: true, child: _Ticker(text, style: const TextStyle(fontSize: 24, height: 1.2, fontWeight: FontWeight.w600, letterSpacing: -0.3))),
          const SizedBox(height: 4),
          Text(sub, style: const TextStyle(color: muted)),
        ]),
      );

  Widget _section(String title, {int? see, String more = 'See all'}) => Padding(
        padding: const EdgeInsets.only(top: 26, bottom: 4),
        child: Row(children: [
          Text(title, style: const TextStyle(color: muted, fontSize: 13, fontWeight: FontWeight.w500)),
          const Spacer(),
          if (see != null) TextButton(onPressed: () => _go(see), style: TextButton.styleFrom(foregroundColor: muted, minimumSize: const Size(44, 36)), child: Text(more)),
        ]),
      );

  // ---- Overview: everything at a glance; each section leads to its tab.

  List<Widget> _overview(Snapshot d) {
    final up = d.apps.where((a) => a.state == 'running').length;
    final sessionsUp = d.sessions.where((s) => s.running).length;
    final backingUp = d.backupRunning || busy == 'backup.run ';
    final trend = live.length > 2 ? live : d.memoryTrend;
    return [
      _title(d.status == 'All apps are running' ? 'Everything is running' : d.status,
          '$up of ${d.apps.length} apps up, $sessionsUp Claude ${sessionsUp == 1 ? 'session' : 'sessions'} running'),
      _Readings(cells: [
        _Cell('Memory free', size(d.freeMb), d.lowMemory ? 'Low: stop a session' : 'of ${size(d.totalMb)}', good: !d.lowMemory, graph: trend),
        _Cell('Temperature', '${d.tempC} °C', d.tempC < 60 ? 'Cool' : 'Hot: check the fan', good: d.tempC < 60),
        _Cell('Storage used', '${d.diskUsedPct}%', d.diskErrors == 0 ? 'No disk errors' : '${d.diskErrors} disk errors', good: d.diskErrors == 0),
        _Cell('Last backup', backingUp ? 'Running' : ago(d.backupAt), backingUp ? 'In progress' : d.backupAt == null ? 'No backup yet' : d.backupOk ? when(d.backupAt) : 'Finished with errors',
            good: d.backupAt == null || d.backupOk),
      ]),
      const SizedBox(height: 10),
      Align(
        alignment: Alignment.centerRight,
        child: OutlinedButton.icon(
          onPressed: backingUp || busy.isNotEmpty ? null : () => _act('backup.run'),
          style: _outline,
          icon: backingUp ? const _Spinner() : const Icon(LucideIcons.databaseBackup, size: 16),
          label: Text(backingUp ? 'Backing up' : 'Run backup'),
        ),
      ),
      _section('Memory'),
      _MemoryBar(d: d),
      _section('Apps', see: 1),
      for (final a in d.apps)
        _Row(
          dot: _appColour(a.state),
          name: a.name,
          detail: a.running ? '${_word(a.state)} · ${size(a.memMb)}' : _word(a.state),
          detailColour: a.state == 'running' ? muted : _appColour(a.state),
          trailing: a.state == 'stopped' ? _small('Start', LucideIcons.play, 'app.start ${a.id}', () => _act('app.start', a.id), a.name) : null,
        ),
      _section('Claude sessions', see: 2),
      for (final s in d.sessions) _sessionRow(s),
      _section('Latest alerts', see: 3),
      if (d.alerts.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('No alerts in the last 14 days.', style: TextStyle(color: muted))),
      for (final a in d.alerts.take(3)) _alertRow(a),
      const SizedBox(height: 24),
      Center(child: TextButton.icon(onPressed: widget.onSignOut, icon: const Icon(LucideIcons.logOut, size: 16), label: const Text('Sign out'), style: TextButton.styleFrom(foregroundColor: muted))),
    ];
  }

  // ---- Apps: every control.

  List<Widget> _apps(Snapshot d) {
    final up = d.apps.where((a) => a.state == 'running').length;
    return [
      _title('Apps', '$up of ${d.apps.length} running. Stop and restart ask you to confirm.'),
      for (final a in d.apps)
        _Row(
          dot: _appColour(a.state),
          name: a.name,
          detail: a.running ? '${_word(a.state)} · ${size(a.memMb)}${a.protected ? ' · Always on' : ''}' : _word(a.state),
          detailColour: a.state == 'running' ? muted : _appColour(a.state),
          trailing: Row(mainAxisSize: MainAxisSize.min, children: [
            if (!(a.running && a.protected))
              _small(a.state == 'stopped' ? 'Start' : 'Restart', a.state == 'stopped' ? LucideIcons.play : LucideIcons.rotateCw,
                  a.state == 'stopped' ? 'app.start ${a.id}' : 'app.restart ${a.id}',
                  () => a.state == 'stopped' ? _act('app.start', a.id) : _act('app.restart', a.id, 'Restart ${a.name}'), a.name),
            PopupMenuButton<String>(
              tooltip: 'More for ${a.name}',
              icon: const Icon(LucideIcons.ellipsisVertical, size: 18, color: muted),
              color: raised,
              onSelected: (k) => switch (k) {
                'open' => _open(a),
                'logs' => _logs(a),
                _ => _act('app.stop', a.id, 'Stop ${a.name}'),
              },
              itemBuilder: (_) => [
                if ((a.url != null || a.port != null) && a.running) const PopupMenuItem(value: 'open', child: _MenuItem(LucideIcons.externalLink, 'Open')),
                const PopupMenuItem(value: 'logs', child: _MenuItem(LucideIcons.scrollText, 'Logs')),
                if (a.running && !a.protected) const PopupMenuItem(value: 'stop', child: _MenuItem(LucideIcons.circleStop, 'Stop')),
              ],
            ),
          ]),
        ),
    ];
  }

  // ---- Sessions.

  List<Widget> _sessions(Snapshot d) {
    final running = d.sessions.where((s) => s.running).toList();
    final used = running.fold<int>(0, (sum, s) => sum + s.memMb);
    return [
      _title('Claude sessions', '${running.isEmpty ? 'None running' : '${running.length} running, using ${size(used)}'}. ${size(d.freeMb)} free${d.lowMemory ? ': stop one first' : ''}.'),
      for (final s in d.sessions) _sessionRow(s),
      if (d.sessions.isEmpty) const Text('No sessions are set up on the Pi.', style: TextStyle(color: muted)),
      if (d.claudeHi != null) ..._hiSender(d.claudeHi!),
    ];
  }

  /// Says hi from every Claude account on the Pi so each one's 5-hour window starts: now, or every day at a set time.
  List<Widget> _hiSender(ClaudeHi hi) {
    final sending = hi.running || busy == 'claude.hi ';
    final parts = hi.lastText.split('/');
    final last = hi.lastAt == null
        ? "It hasn't run yet."
        : 'Last run ${ago(hi.lastAt)}: ${hi.lastOk == true ? 'every account said hi (${parts.last})' : '${parts.first} of ${parts.last} accounts said hi; check the logins'}.';
    return [
      _section('Start the 5-hour windows'),
      const Text("Says a short hi from every Claude account on the Pi, so each account's 5-hour window starts counting.", style: TextStyle(color: muted, height: 1.4)),
      const SizedBox(height: 14),
      FilledButton.icon(
        onPressed: sending || busy.isNotEmpty ? null : () => _act('claude.hi'),
        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
        icon: _Swap(child: sending ? const _Spinner(key: ValueKey('busy'), color: ground) : const Icon(LucideIcons.send, size: 17, key: ValueKey('send'))),
        label: Text(sending ? 'Saying hi' : 'Send hi now', style: const TextStyle(fontWeight: FontWeight.w600)),
      ),
      const SizedBox(height: 10),
      Row(children: [
        Expanded(
          child: OutlinedButton.icon(
            onPressed: busy.isNotEmpty ? null : () => _pickHiTime(hi),
            style: _outline,
            icon: const Icon(LucideIcons.clock, size: 16),
            label: Text(hi.at == null ? 'Set a daily time' : 'Every day at ${hi.at}'),
          ),
        ),
        if (hi.at != null) ...[
          const SizedBox(width: 8),
          TextButton(onPressed: busy.isNotEmpty ? null : () => _act('claude.schedule', 'off'), style: TextButton.styleFrom(minimumSize: const Size(64, 44)), child: const Text('Turn off')),
        ],
      ]),
      const SizedBox(height: 8),
      Text('${hi.at == null ? 'Off: no daily time.' : "On (the Pi's time)."} $last', style: const TextStyle(color: muted, fontSize: 12)),
    ];
  }

  Future<void> _pickHiTime(ClaudeHi hi) async {
    final now = hi.at?.split(':');
    final picked = await showTimePicker(
      context: context,
      initialTime: now == null ? const TimeOfDay(hour: 8, minute: 0) : TimeOfDay(hour: int.parse(now[0]), minute: int.parse(now[1])),
      helpText: 'Say hi every day at',
    );
    if (picked == null || !mounted) return;
    String two(int n) => n.toString().padLeft(2, '0');
    await _act('claude.schedule', '${two(picked.hour)}:${two(picked.minute)}');
  }

  Widget _sessionRow(Session s) => _Row(
        dot: s.starting ? warm : s.running ? ok : edge,
        pulse: s.starting,
        name: s.name,
        detail: s.starting ? 'Starting' : s.running ? 'Running · ${size(s.memMb)}' : 'Stopped',
        detailColour: s.starting ? warm : muted,
        trailing: s.running
            ? _small('Stop', LucideIcons.circleStop, 'session.stop ${s.name}', () => _act('session.stop', s.name, 'Stop ${s.name}'), s.name)
            : _small('Start', LucideIcons.play, 'session.start ${s.name}', () => _act('session.start', s.name), s.name),
      );

  // ---- Alerts.

  List<Widget> _alerts(Snapshot d) {
    final attention = d.alerts.where((a) => a.attention).length;
    return [
      _title('Alerts', d.alerts.isEmpty ? 'Nothing in the last 14 days.' : '${d.alerts.length} in the last 14 days${attention > 0 ? ', $attention worth a look' : ''}. The same alerts go to Discord.'),
      for (final a in d.alerts) _alertRow(a),
    ];
  }

  Widget _alertRow(({String text, int at, bool attention}) a) => Container(
        padding: const EdgeInsets.symmetric(vertical: 11),
        decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: line))),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(
              width: 22,
              child: a.attention ? const Icon(LucideIcons.triangleAlert, size: 15, color: warm, semanticLabel: 'Worth a look') : const Icon(LucideIcons.bell, size: 15, color: muted)),
          Expanded(child: Text(a.text, style: TextStyle(color: a.attention ? warm : ink))),
          const SizedBox(width: 10),
          Text(ago(a.at), style: const TextStyle(color: muted, fontSize: 12)),
        ]),
      );

  Widget _small(String label, IconData icon, String key, VoidCallback run, String name) {
    final working = busy == key;
    return OutlinedButton.icon(
      onPressed: busy.isNotEmpty ? null : run,
      style: _outline,
      icon: _Swap(child: working ? const _Spinner(key: ValueKey('busy')) : Icon(icon, size: 15, key: ValueKey(icon))),
      label: Text(label, semanticsLabel: '$label $name'),
    );
  }
}

final _outline = OutlinedButton.styleFrom(
  minimumSize: const Size(88, 44),
  padding: const EdgeInsets.symmetric(horizontal: 12),
  foregroundColor: ink,
  backgroundColor: raised,
  side: const BorderSide(color: edge),
  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
);

Color _appColour(String state) => state == 'running' ? ok : state == 'unhealthy' ? warm : bad;
String _word(String state) => '${state[0].toUpperCase()}${state.substring(1)}';

class _MenuItem extends StatelessWidget {
  const _MenuItem(this.icon, this.text);
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) => Row(children: [Icon(icon, size: 17), const SizedBox(width: 12), Text(text)]);
}

/// One line in a list: a state light, a name, a written state, and an optional control.
class _Row extends StatelessWidget {
  const _Row({required this.dot, required this.name, required this.detail, required this.detailColour, this.trailing, this.pulse = false});
  final Color dot, detailColour;
  final String name, detail;
  final Widget? trailing;
  final bool pulse;

  @override
  Widget build(BuildContext context) => Container(
        constraints: const BoxConstraints(minHeight: 56),
        decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: line))),
        child: Row(children: [
          _Dot(color: dot, pulse: pulse),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              Text(name, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w500)),
              const SizedBox(height: 1),
              _Ticker(detail, style: TextStyle(color: detailColour, fontSize: 12)),
            ]),
          ),
          if (trailing != null) ...[const SizedBox(width: 8), trailing!],
        ]),
      );
}

class _Cell {
  const _Cell(this.label, this.value, this.note, {required this.good, this.graph});
  final String label, value, note;
  final bool good;
  final List<double>? graph;
}

/// Four readings in one quiet panel, two by two.
class _Readings extends StatelessWidget {
  const _Readings({required this.cells});
  final List<_Cell> cells;

  Widget _cell(_Cell c) => Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(c.label, style: const TextStyle(color: muted, fontSize: 12)),
          const SizedBox(height: 3),
          _Ticker(c.value, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600, letterSpacing: -0.3)),
          Text(c.note, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: c.good ? muted : bad, fontSize: 12)),
          if (c.graph != null) ...[
            const SizedBox(height: 8),
            ExcludeSemantics(child: SizedBox(height: 26, width: double.infinity, child: CustomPaint(painter: _Trend(c.graph!)))),
          ],
        ]),
      );

  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(color: panel, border: Border.all(color: line), borderRadius: BorderRadius.circular(16)),
        child: Column(children: [
          IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Expanded(child: _cell(cells[0])), const VerticalDivider(width: 1, color: line), Expanded(child: _cell(cells[1]))])),
          const Divider(height: 1, color: line),
          IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Expanded(child: _cell(cells[2])), const VerticalDivider(width: 1, color: line), Expanded(child: _cell(cells[3]))])),
        ]),
      );
}

/// Who holds the memory. Every app keeps its segment and colour, so stopping one shrinks its own slice to nothing.
class _MemoryBar extends StatelessWidget {
  const _MemoryBar({required this.d});
  final Snapshot d;

  @override
  Widget build(BuildContext context) {
    final colours = _colours(d.apps);
    final apps = [...d.apps]..sort((a, b) => a.id.compareTo(b.id));
    final sessions = d.sessions.where((s) => s.running).fold<int>(0, (sum, s) => sum + s.memMb);
    final parts = [
      for (final a in apps) (key: a.id, mb: a.running ? a.memMb : 0, colour: colours[a.id]!),
      (key: 'system', mb: d.systemMb, colour: _other),
      (key: 'sessions', mb: sessions, colour: warm),
    ];
    final top = [...d.apps.where((a) => a.running)]..sort((a, b) => b.memMb.compareTo(a.memMb));
    final rest = top.skip(3).fold<int>(0, (sum, a) => sum + a.memMb);
    final still = MediaQuery.disableAnimationsOf(context);

    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(4),
        child: Container(
          height: 8,
          color: raised,
          child: LayoutBuilder(builder: (_, box) {
            final gaps = parts.where((p) => p.mb > 0).length * 2.0;
            final width = (box.maxWidth - gaps).clamp(0.0, double.infinity);
            return Row(children: [
              for (final p in parts)
                AnimatedContainer(
                  key: ValueKey(p.key),
                  duration: still ? Duration.zero : const Duration(milliseconds: 600),
                  curve: Curves.easeOutCubic,
                  width: width * p.mb / d.totalMb,
                  margin: EdgeInsets.only(right: p.mb > 0 ? 2 : 0),
                  color: p.colour,
                ),
            ]);
          }),
        ),
      ),
      const SizedBox(height: 10),
      Wrap(spacing: 14, runSpacing: 6, children: [
        for (final a in top.take(3)) _Key(colours[a.id]!, a.name, size(a.memMb)),
        if (rest + d.systemMb > 0) _Key(_other, top.length > 3 ? 'System and ${top.length - 3} more' : 'System', size(rest + d.systemMb)),
        if (sessions > 0) _Key(warm, 'Claude sessions', size(sessions)),
        _Key(raised, 'Free', size(d.freeMb)),
      ]),
    ]);
  }
}

class _Key extends StatelessWidget {
  const _Key(this.colour, this.name, this.value);
  final Color colour;
  final String name, value;

  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 7, height: 7, decoration: BoxDecoration(color: colour, shape: BoxShape.circle, border: Border.all(color: edge, width: colour == raised ? 1 : 0))),
        const SizedBox(width: 6),
        Text(name, style: const TextStyle(fontSize: 12)),
        const SizedBox(width: 4),
        Text(value, style: const TextStyle(fontSize: 12, color: muted)),
      ]);
}

/// The floating tab bar: a detached pill above the system bar. One highlight slides to the chosen tab.
class _TabBar extends StatelessWidget {
  const _TabBar({required this.index, required this.onTap, required this.badges});
  final int index;
  final ValueChanged<int> onTap;
  final List<int> badges;

  @override
  Widget build(BuildContext context) {
    final still = MediaQuery.disableAnimationsOf(context);
    return SafeArea(
      top: false,
      minimum: const EdgeInsets.only(bottom: 10),
      child: _Narrow(
        child: Container(
          height: 64,
          margin: const EdgeInsets.symmetric(horizontal: 16),
          padding: const EdgeInsets.all(5),
          decoration: BoxDecoration(
            color: side,
            borderRadius: BorderRadius.circular(22),
            border: Border.all(color: edge),
            boxShadow: const [BoxShadow(color: Color(0x99000000), blurRadius: 28, offset: Offset(0, 10))],
          ),
          child: Stack(children: [
            AnimatedAlign(
              duration: still ? Duration.zero : const Duration(milliseconds: 340),
              curve: Curves.easeOutCubic,
              alignment: Alignment(-1 + 2 * index / (_tabs.length - 1), 0),
              child: FractionallySizedBox(
                widthFactor: 1 / _tabs.length,
                heightFactor: 1,
                child: DecoratedBox(decoration: BoxDecoration(color: raised, borderRadius: BorderRadius.circular(17))),
              ),
            ),
            Row(children: [
              for (final (i, (label, icon)) in _tabs.indexed)
                Expanded(
                  child: Semantics(
                    selected: i == index,
                    button: true,
                    label: badges[i] > 0 ? '$label, ${badges[i]} need attention' : label,
                    excludeSemantics: true,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(17),
                      onTap: () => onTap(i),
                      child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                        AnimatedScale(
                          scale: i == index ? 1.08 : 1,
                          duration: still ? Duration.zero : const Duration(milliseconds: 240),
                          curve: Curves.easeOutCubic,
                          child: Badge(
                            isLabelVisible: badges[i] > 0,
                            backgroundColor: warm,
                            textColor: ground,
                            label: Text('${badges[i]}'),
                            child: Icon(icon, size: 20, color: i == index ? ink : muted),
                          ),
                        ),
                        const SizedBox(height: 3),
                        AnimatedDefaultTextStyle(
                          duration: const Duration(milliseconds: 200),
                          style: TextStyle(fontSize: 11.5, color: i == index ? ink : muted, fontWeight: i == index ? FontWeight.w600 : FontWeight.w400),
                          child: Text(label),
                        ),
                      ]),
                    ),
                  ),
                ),
            ]),
          ]),
        ),
      ),
    );
  }
}

/// Tab content changes with Material's fade-through: the old tab fades out, the new one fades in and settles from 98%.
class _Switch extends StatelessWidget {
  const _Switch({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final still = MediaQuery.disableAnimationsOf(context);
    return AnimatedSwitcher(
      duration: still ? Duration.zero : const Duration(milliseconds: 300),
      transitionBuilder: (child, a) => FadeTransition(
        opacity: CurvedAnimation(parent: a, curve: const Interval(0.35, 1, curve: Curves.easeOut)),
        child: ScaleTransition(scale: Tween(begin: 0.98, end: 1.0).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic)), child: child),
      ),
      child: child,
    );
  }
}

/// Cross-fades a small icon, for example a button's icon becoming a spinner while it works.
class _Swap extends StatelessWidget {
  const _Swap({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => AnimatedSwitcher(
        duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 150),
        child: child,
      );
}

/// A value that rolls in when it changes, so a fresh reading is noticeable without shouting.
class _Ticker extends StatelessWidget {
  const _Ticker(this.text, {required this.style});
  final String text;
  final TextStyle style;

  @override
  Widget build(BuildContext context) => AnimatedSwitcher(
        duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 380),
        switchInCurve: Curves.easeOutCubic,
        switchOutCurve: Curves.easeInCubic,
        layoutBuilder: (current, previous) => Stack(alignment: Alignment.centerLeft, children: [...previous, ?current]),
        transitionBuilder: (child, a) => ClipRect(
          child: FadeTransition(
            opacity: a,
            child: SlideTransition(position: Tween(begin: const Offset(0, 0.45), end: Offset.zero).animate(a), child: child),
          ),
        ),
        child: Text(text, key: ValueKey(text), style: style),
      );
}

/// Shows or hides a line with a short reveal.
class _Reveal extends StatelessWidget {
  const _Reveal({required this.show, required this.child});
  final bool show;
  final Widget child;

  @override
  Widget build(BuildContext context) => AnimatedSize(
        duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 220),
        curve: Curves.easeOutCubic,
        child: show ? child : const SizedBox(width: double.infinity),
      );
}

/// A state light. It breathes while something is in progress, and sends out one ring whenever `beat` changes:
/// the Pi's heartbeat, one per fresh reading. The state is always written beside it.
class _Dot extends StatefulWidget {
  const _Dot({required this.color, this.pulse = false, this.beat});
  final Color color;
  final bool pulse;
  final int? beat;

  @override
  State<_Dot> createState() => _DotState();
}

class _DotState extends State<_Dot> with TickerProviderStateMixin {
  late final breathe = AnimationController(vsync: this, duration: const Duration(milliseconds: 900), value: 1);
  late final ring = AnimationController(vsync: this, duration: const Duration(milliseconds: 900));

  bool get _still => MediaQuery.disableAnimationsOf(context);

  void _sync() {
    if (widget.pulse && !_still) {
      if (!breathe.isAnimating) breathe.repeat(min: 0.3, max: 1, reverse: true);
    } else {
      breathe
        ..stop()
        ..value = 1;
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(_Dot old) {
    super.didUpdateWidget(old);
    _sync();
    if (widget.beat != null && widget.beat != old.beat && !_still) ring.forward(from: 0);
  }

  @override
  void dispose() {
    breathe.dispose();
    ring.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox(
        width: 8,
        height: 8,
        child: Stack(clipBehavior: Clip.none, alignment: Alignment.center, children: [
          AnimatedBuilder(
            animation: ring,
            builder: (_, _) => ring.isAnimating
                ? Transform.scale(
                    scale: 1 + Curves.easeOutCubic.transform(ring.value) * 1.8,
                    child: Container(
                      width: 8,
                      height: 8,
                      decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: widget.color.withValues(alpha: 0.7 * (1 - ring.value)), width: 1.2)),
                    ),
                  )
                : const SizedBox.shrink(),
          ),
          FadeTransition(
            opacity: breathe,
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 300),
              width: 8,
              height: 8,
              decoration: BoxDecoration(color: widget.color, shape: BoxShape.circle),
            ),
          ),
        ]),
      );
}

/// Keeps the layout phone-sized and centred on a tablet instead of stretching it across the screen.
class _Narrow extends StatelessWidget {
  const _Narrow({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => Center(heightFactor: 1, child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 600), child: child));
}

/// Shows that something is working. Stands still when the phone has animations turned off.
class _Spinner extends StatelessWidget {
  const _Spinner({super.key, this.size = 16, this.color = muted});
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: size,
        height: size,
        child: MediaQuery.disableAnimationsOf(context) ? Icon(LucideIcons.loader, size: size, color: color) : CircularProgressIndicator(strokeWidth: 2, color: color),
      );
}

/// A thin line of free memory, newest on the right.
class _Trend extends CustomPainter {
  _Trend(List<double> values) : values = List.of(values);
  final List<double> values;

  @override
  void paint(Canvas canvas, Size size) {
    if (values.length < 2) return; // history is empty right after the Pi restarts
    final low = values.reduce((a, b) => a < b ? a : b);
    final high = values.reduce((a, b) => a > b ? a : b);
    final path = Path();
    for (final (i, v) in values.indexed) {
      final x = i * size.width / (values.length - 1);
      final y = size.height * 0.9 - (v - low) / (high == low ? 1 : high - low) * size.height * 0.8;
      i == 0 ? path.moveTo(x, y) : path.lineTo(x, y);
    }
    canvas.drawPath(
        path,
        Paint()
          ..color = accent
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6
          ..strokeJoin = StrokeJoin.round);
  }

  @override
  bool shouldRepaint(_Trend old) => old.values.length != values.length || old.values.last != values.last || old.values.first != values.first;
}
