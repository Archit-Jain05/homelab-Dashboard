import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';

import 'bento.dart';
import 'homelab.dart';
import 'lock.dart';
import 'notify.dart';
import 'password_field.dart';
import 'terminal.dart';
import 'update_ui.dart';
import 'theme.dart';

void main() => runApp(const HomelabApp());

/// Opens an address in the browser, or in the app that owns it. Tests swap it to see what would open.
Future<bool> Function(Uri) openLink = (u) => launchUrl(u, mode: LaunchMode.externalApplication);

class HomelabApp extends StatelessWidget {
  const HomelabApp({super.key, this.home = const Start()});
  final Widget home;

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'homelab',
    theme: theme,
    debugShowCheckedModeBanner: false,
    builder: (_, child) => LockGate(child: child!),
    home: home,
  );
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
    // from the lock screen: also close whatever was open on top of the dashboard
    forgetLogin = () async {
      Navigator.of(context).popUntil((r) => r.isFirst);
      await _signOut();
    };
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
    unawaited(dropTerminalKey());
    unawaited(pushOff()); // signed out: this phone no longer hears about the server
    setState(() => api = null);
  }

  /// The server asked for the password again (30 days are over, or it was changed). Nobody chose to leave: the notifications and
  /// the home-screen widget go on.
  Future<void> _expired() async {
    await _store.delete(key: 'token');
    setState(() => api = null);
  }

  @override
  Widget build(BuildContext context) {
    if (!ready) return const Scaffold();
    final current = api;
    return current == null ? SignIn(server: server, access: access, onSignedIn: _signedIn) : Dashboard(api: current, onSignOut: _signOut, onExpired: _expired);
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
  bool needCode = false; // 5 wrong passwords locked the login: the server wants an authenticator code too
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
            error = '5 wrong passwords locked the login. Enter the 6-digit code from your authenticator app too.';
          });
        }
        return;
      }
      await api.login(password.text, code.text.trim());
      await widget.onSignedIn(api, address.text.trim());
    } on ServerDown {
      if (mounted) setState(() => error = 'Server down: nothing answered at ${uri.host}.${uri.scheme == 'https' ? '' : ' Is Tailscale on?'}');
    } on ApiError catch (e) {
      // that wrong password may have been the one that locked the login: ask again so the code field shows
      final lockedNow = await Api(uri, access: AccessToken(accessId.text.trim(), accessSecret.text.trim())).needsCode().catchError((_) => needCode);
      if (mounted) {
        setState(() {
          needCode = lockedNow;
          error = e.message;
        });
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  InputDecoration _field(String label, IconData icon, {Widget? suffix}) => InputDecoration(
    labelText: label,
    prefixIcon: Icon(icon, size: 18, color: muted),
    suffixIcon: suffix,
  );

  @override
  Widget build(BuildContext context) {
    final wide = isWide(context);
    final intro = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        const Row(
          children: [
            _Mark(size: 44),
            SizedBox(width: 14),
            Text('homelab', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w600, letterSpacing: -0.4)),
          ],
        ),
        const SizedBox(height: 14),
        const Text('Sign in to your home server: its public address from anywhere, or its Tailscale address with Tailscale on.', style: TextStyle(color: muted, fontSize: 15, height: 1.45)),
        if (wide) ...[
          const SizedBox(height: 20),
          for (final (icon, text) in const [(LucideIcons.layoutGrid, 'Health, apps and Claude sessions at a glance'), (LucideIcons.shieldCheck, 'Password, then your authenticator code if it is on')])
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Row(
                children: [
                  Icon(icon, size: 16, color: accent),
                  const SizedBox(width: 10),
                  Expanded(child: Text(text, style: small)),
                ],
              ),
            ),
        ],
      ],
    );
    final form = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        TextField(controller: address, keyboardType: TextInputType.url, autocorrect: false, decoration: _field('Server address', LucideIcons.globe)),
        const SizedBox(height: 12),
        TextField(
          controller: password,
          obscureText: !reveal,
          enableSuggestions: false,
          autocorrect: false,
          onChanged: (_) => error.isNotEmpty ? setState(() => error = '') : null,
          onSubmitted: (_) => _submit(),
          decoration: _field(
            'Password',
            LucideIcons.lock,
            suffix: IconButton(
              tooltip: reveal ? 'Hide password' : 'Show password',
              onPressed: () => setState(() => reveal = !reveal),
              icon: Icon(reveal ? LucideIcons.eyeOff : LucideIcons.eye, size: 18, color: muted),
            ),
          ),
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
            style: TextButton.styleFrom(foregroundColor: muted, padding: const EdgeInsets.symmetric(horizontal: 4)),
            icon: Icon(showAccess ? LucideIcons.chevronDown : LucideIcons.chevronRight, size: 16),
            label: const Text('Cloudflare Access (public address)'),
          ),
        ),
        _Reveal(
          show: showAccess,
          child: Column(
            children: [
              TextField(controller: accessId, autocorrect: false, enableSuggestions: false, decoration: _field('Service token client ID', LucideIcons.idCard)),
              const SizedBox(height: 12),
              PasswordField(controller: accessSecret, decoration: _field('Service token client secret', LucideIcons.keyRound)),
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text('Only for a public address protected by Cloudflare Access. Leave empty on Tailscale.', style: small),
              ),
            ],
          ),
        ),
        _Reveal(
          show: error.isNotEmpty,
          child: Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Text(error, style: const TextStyle(color: bad)),
          ),
        ),
        const SizedBox(height: 18),
        FilledButton.icon(
          onPressed: busy ? null : _submit,
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
          icon: busy ? const _Spinner(color: ground) : const Icon(LucideIcons.logIn, size: 18),
          label: Text(busy ? 'Checking' : 'Sign in'),
        ),
      ],
    );
    return Scaffold(
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, box) => SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: math.max(0, box.maxHeight - 48)),
              child: Center(
                child: ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: wide ? 880 : 440),
                  // On its side: what this is on the left, the form on the right, so the form never sits below the fold.
                  child: wide
                      ? Row(
                          children: [
                            Expanded(child: intro),
                            const SizedBox(width: 56),
                            Expanded(child: form),
                          ],
                        )
                      : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [intro, const SizedBox(height: 28), form]),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

const _tabs = [('Overview', LucideIcons.layoutGrid), ('Apps', LucideIcons.box), ('Sessions', LucideIcons.bot), ('Alerts', LucideIcons.bell), ('Terminal', LucideIcons.squareTerminal)];

Map<String, Color> _colours(List<App> apps) {
  final ids = [for (final a in apps) a.id]..sort();
  return {for (final (i, id) in ids.indexed) id: series[i % series.length]};
}

/// How many 5-second readings the live memory graph keeps: six minutes.
const _keep = 72;

class Dashboard extends StatefulWidget {
  const Dashboard({super.key, required this.api, required this.onSignOut, this.onExpired, this.every = const Duration(seconds: 5)});
  final Api api;
  final VoidCallback onSignOut;
  final VoidCallback? onExpired; // the server no longer takes this phone's token; without it, like signing out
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
  bool allPast = false; // the Sessions tab shows every stopped session, not just the latest
  final live = <double>[]; // free memory at every reading, for a graph that moves between the Pi's minute readings
  final scaffold = GlobalKey<ScaffoldState>();
  late final shell = ShellSession(widget.api); // the terminal's tabs, kept while signed in
  bool full = false; // fullscreen: no system bars, header or navigation; kept for the next start (a tablet on the wall)
  bool sideOpen = true; // fullscreen's sidebar, also kept
  bool accountOpen = false; // which panel the end drawer holds: the account, or the notifications
  List<String> read = []; // notification read marks (the same ids as web/lib/notices.ts), kept on this phone

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _store
        .read(key: 'read')
        .then((v) {
          if (v != null && mounted) setState(() => read = List<String>.from(jsonDecode(v)));
        })
        .catchError((_) {});
    _store.read(key: 'side').then((v) => v == '0' && mounted ? setState(() => sideOpen = false) : null).catchError((_) => null);
    _store.read(key: 'full').then((v) => v == '1' && mounted ? _setFull(true) : null).catchError((_) => null);
    _refresh();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) checkAtStart(context); // quiet: says nothing unless there is a newer release to offer
    });
    timer = Timer.periodic(widget.every, (_) {
      if (visible) _refresh(); // nothing is asked of the Pi while the app is in the background
    });
  }

  @override
  void dispose() {
    if (full) SystemChrome.setEnabledSystemUIMode(SystemUiMode.manual, overlays: SystemUiOverlay.values); // signed out
    timer?.cancel();
    shell.dispose();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    visible = state == AppLifecycleState.resumed;
    if (visible) _refresh();
    // the terminal's tabs keep running on the Pi; the phone only stops watching while it's away
    // (paused, not merely inactive: the notification shade or a system dialog must not disconnect it)
    if (tab == 4 && visible) shell.resume();
    if (tab == 4 && state == AppLifecycleState.paused) shell.pause();
  }

  bool _pushed = false;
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
          read = keepRead(read, notices(next)); // a problem that clears and comes back is unread again
          error = '';
          down = false;
          downSince = null;
          beats++;
          live.add(next.freeMb.toDouble()); // free memory, the same measure as the Pi's minute history
          if (live.length > _keep) live.removeAt(0);
        });
        unawaited(_feedWidget());
        if (!_pushed) unawaited(autoPush(widget.api)); // once per start
        _pushed = true;
      }
    } on LoggedOut {
      (widget.onExpired ?? widget.onSignOut)();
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
      await _widgetCall('configure', {'server': widget.api.server.toString(), 'key': key, 'accessId': widget.api.access?.id ?? '', 'accessSecret': widget.api.access?.secret ?? ''});
      _widgetAt = DateTime.now();
      return;
    }
    if (DateTime.now().difference(_widgetAt) < const Duration(minutes: 1)) return;
    _widgetAt = DateTime.now();
    await _widgetCall('update');
  }

  void _say(String text) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  /// Stopping and restarting interrupt something, so they are confirmed first.
  Future<void> _act(String action, [String? target, String? confirm, String? warning]) async {
    if (confirm != null) {
      final yes = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text('$confirm?'),
          content: warning == null ? null : Text(warning),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(confirm.startsWith('Shut down') ? 'Shut down' : confirm.split(' ').first)),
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
      (widget.onExpired ?? widget.onSignOut)();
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
            appBar: AppBar(title: Text('Logs of ${app.name}'), backgroundColor: ground, surfaceTintColor: Colors.transparent),
            body: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: SafeArea(
                top: false,
                child: SelectableText('${reply['logs']}', style: mono(11.5, weight: 400, color: muted).copyWith(height: 1.5)),
              ),
            ),
          ),
        ),
      );
    } on LoggedOut {
      (widget.onExpired ?? widget.onSignOut)();
    } on ApiError catch (e) {
      if (mounted) _say(e.message);
    }
  }

  Future<void> _visit(Uri url) async {
    if (!await openLink(url) && mounted) _say('No app can open $url');
  }

  /// Its public address when it has one, else its port on the Pi (Tailscale).
  void _open(App app) => _visit(app.link(widget.api.server)!);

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
    builder: (context) {
      final side = isWide(context) ? 24.0 : 16.0;
      return RefreshIndicator(
        onRefresh: _refresh,
        color: accent,
        backgroundColor: raised,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: EdgeInsets.fromLTRB(side, 8, side, 28 + MediaQuery.paddingOf(context).bottom), children: children),
      );
    },
  );

  bool _scrolled(UserScrollNotification n) {
    if (MediaQuery.disableAnimationsOf(context)) return false; // keep the bar still when animations are off
    final hide = n.direction == ScrollDirection.reverse
        ? true
        : n.direction == ScrollDirection.forward
        ? false
        : navHidden;
    if (hide != navHidden) setState(() => navHidden = hide);
    return false;
  }

  void _setFull(bool on) {
    setState(() => full = on);
    SystemChrome.setEnabledSystemUIMode(on ? SystemUiMode.immersiveSticky : SystemUiMode.manual, overlays: on ? null : SystemUiOverlay.values);
    unawaited(_store.write(key: 'full', value: on ? '1' : '0').catchError((_) {}));
  }

  void _setSide(bool open) {
    setState(() => sideOpen = open);
    unawaited(_store.write(key: 'side', value: open ? '1' : '0').catchError((_) {}));
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !full, // back leaves fullscreen first
    onPopInvokedWithResult: (popped, _) => popped ? null : _setFull(false),
    child: _frame(context),
  );

  Widget _frame(BuildContext context) {
    final d = data;
    if (d == null) {
      return Scaffold(
        body: SafeArea(child: _Narrow(child: _pullable(_waiting()))),
      );
    }

    final pages = [_overview, _apps, _sessions, _alerts, (Snapshot _) => const <Widget>[]];
    final still = MediaQuery.disableAnimationsOf(context);
    final badges = [0, d.apps.where((a) => a.state != 'running').length, 0, d.alerts.where((a) => a.attention).length, 0];
    final rail = hasRail(context);
    final side = isWide(context) ? 24.0 : 16.0;
    // the terminal fills the screen instead of scrolling with a page; room is kept under it for the floating tab bar
    final content = tab == 4
        ? Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // typing on a phone on its side: every line counts
              if (!full && !(MediaQuery.viewInsetsOf(context).bottom > 0 && MediaQuery.sizeOf(context).height < 520))
                Padding(padding: EdgeInsets.fromLTRB(side, 8, side, 0), child: _top(d)),
              Expanded(child: TerminalPane(session: shell)),
              if (!rail && !full && MediaQuery.viewInsetsOf(context).bottom == 0) SizedBox(height: 84 + MediaQuery.paddingOf(context).bottom),
            ],
          )
        : NotificationListener<UserScrollNotification>(
            onNotification: _scrolled,
            child: _Switch(
              child: _pullable(key: ValueKey(tab), [
                if (!full) _top(d),
                _Reveal(show: down, child: down ? _downBanner() : const SizedBox.shrink()),
                // a stale reading is dimmed, so it never passes for a live one
                AnimatedOpacity(
                  opacity: down ? 0.5 : 1,
                  duration: still ? Duration.zero : const Duration(milliseconds: 300),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: pages[tab](d)),
                ),
              ]),
            ),
          );

    // On its side the navigation moves to a rail, and the pages become dashboards that use the width.
    final drawer = Drawer(
      width: math.min(400, MediaQuery.sizeOf(context).width),
      backgroundColor: surface,
      shape: const RoundedRectangleBorder(),
      child: SafeArea(child: accountOpen ? _accountPanel(d) : _noticePanel(d)),
    );
    if (full) {
      return Scaffold(
        key: scaffold,
        endDrawer: drawer,
        body: Stack(
          children: [
            Row(
              children: [
                if (sideOpen) ...[
                  SafeArea(
                    right: false,
                    child: _Rail(
                      index: tab,
                      onTap: _go,
                      badges: badges,
                      leading: Column(
                        children: [
                          IconButton(onPressed: () => _setSide(false), tooltip: 'Hide the sidebar', icon: const Icon(LucideIcons.panelLeftClose, size: 19)),
                          IconButton(onPressed: () => _setFull(false), tooltip: 'Leave fullscreen', icon: const Icon(LucideIcons.minimize, size: 18)),
                        ],
                      ),
                    ),
                  ),
                  const VerticalDivider(width: 1, thickness: 1, color: line),
                ],
                Expanded(child: SafeArea(left: !sideOpen, bottom: false, child: content)),
              ],
            ),
            if (!sideOpen) // a small handle halfway down the edge, off everything
              Align(
                alignment: Alignment.centerLeft,
                child: Tooltip(
                  message: 'Show the sidebar',
                  child: Material(
                    color: raised.withValues(alpha: 0.9),
                    borderRadius: const BorderRadius.horizontal(right: Radius.circular(12)),
                    clipBehavior: Clip.antiAlias,
                    child: InkWell(
                      onTap: () => _setSide(true),
                      child: const SizedBox(width: 24, height: 72, child: Icon(LucideIcons.chevronRight, size: 16, color: ink)),
                    ),
                  ),
                ),
              ),
          ],
        ),
      );
    }
    if (rail) {
      return Scaffold(
        key: scaffold,
        endDrawer: drawer,
        body: Row(
          children: [
            SafeArea(
              right: false,
              child: _Rail(
                index: tab,
                onTap: _go,
                badges: badges,
                leading: const Padding(padding: EdgeInsets.only(top: 10, bottom: 8), child: _Mark(size: 36)),
              ),
            ),
            const VerticalDivider(width: 1, thickness: 1, color: line),
            Expanded(child: SafeArea(left: false, bottom: false, child: content)),
          ],
        ),
      );
    }
    return Scaffold(
      key: scaffold,
      endDrawer: drawer,
      extendBody: true, // the tab bar floats over the content
      body: SafeArea(bottom: false, child: content),
      bottomNavigationBar: AnimatedSlide(
        offset: navHidden ? const Offset(0, 1.4) : Offset.zero,
        duration: Duration(milliseconds: navHidden ? 200 : 300),
        curve: navHidden ? Curves.easeInCubic : Curves.easeOutCubic,
        child: _TabBar(index: tab, onTap: _go, badges: badges),
      ),
    );
  }

  List<Widget> _waiting() {
    final host = widget.api.server.host;
    final h = MediaQuery.sizeOf(context).height;
    return [
      SizedBox(height: h * 0.2),
      if (error.isEmpty) ...[
        const Center(child: _Spinner(size: 22)),
        const SizedBox(height: 16),
        const Text(
          'Reading the Pi',
          textAlign: TextAlign.center,
          style: TextStyle(color: muted),
        ),
      ] else ...[
        Icon(down ? LucideIcons.serverOff : LucideIcons.triangleAlert, size: 34, color: warn),
        const SizedBox(height: 16),
        Text(
          down ? 'Server down' : 'Something went wrong',
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600, letterSpacing: -0.3),
        ),
        const SizedBox(height: 8),
        Text(
          down ? 'Nothing answered at $host. Check that the Pi is on and ${widget.api.server.scheme == 'https' ? 'this device is online' : 'Tailscale is connected on this device, or switch to the public address'}.' : error,
          textAlign: TextAlign.center,
          style: const TextStyle(color: muted, height: 1.45),
        ),
        const SizedBox(height: 6),
        Text('Pull down to try again. It also retries every ${widget.every.inSeconds} seconds${tried == null ? '' : ', last at ${_clock(tried!)}'}.', textAlign: TextAlign.center, style: small),
        const SizedBox(height: 20),
        Center(
          child: OutlinedButton.icon(onPressed: _refresh, icon: const Icon(LucideIcons.refreshCw, size: 16), label: const Text('Try again')),
        ),
      ],
      const SizedBox(height: 12),
      Center(
        child: TextButton.icon(
          onPressed: widget.onSignOut,
          style: TextButton.styleFrom(foregroundColor: muted),
          icon: const Icon(LucideIcons.logOut, size: 16),
          label: const Text('Change server or sign out'),
        ),
      ),
    ];
  }

  /// Whether the readings are live: the light beats once per fresh reading. The apps' state is in the status tile.
  Widget _live(Snapshot d) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      _Dot(color: down ? bad : ok, pulse: d.backupRunning, beat: down ? null : beats),
      const SizedBox(width: 8),
      Text(down ? 'Offline' : 'Live', style: small),
    ],
  );

  Widget _top(Snapshot d) {
    final rail = hasRail(context); // the rail carries the server mark
    return SizedBox(
      height: rail ? 52 : 56,
      child: Row(
        children: [
          if (tab == 0 && !rail) ...[const _Mark(size: 28), const SizedBox(width: 10)],
          Expanded(
            child: Semantics(
              header: true,
              child: Text(
                const ['homelab', 'Apps', 'Sessions', 'Alerts', 'Terminal'][tab],
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: tab == 0 && !rail ? 17 : 22, fontWeight: FontWeight.w600, letterSpacing: -0.3),
              ),
            ),
          ),
          const SizedBox(width: 10),
          _live(d),
          const SizedBox(width: 6),
          IconButton(onPressed: () => _setFull(true), tooltip: 'Fullscreen', icon: const Icon(LucideIcons.maximize, size: 19)),
          _bell(d),
          _accountButton(),
        ],
      ),
    );
  }

  void _panel(bool account) {
    setState(() => accountOpen = account);
    scaffold.currentState?.openEndDrawer();
  }

  void _saveRead(List<String> next) {
    setState(() => read = next);
    unawaited(_store.write(key: 'read', value: jsonEncode(next)).catchError((_) {}));
  }

  Widget _bell(Snapshot d) {
    final count = unread(notices(d), read);
    return IconButton(
      onPressed: () => _panel(false),
      tooltip: count == 0 ? 'Notifications, none unread' : 'Notifications, $count unread',
      icon: Badge(isLabelVisible: count > 0, backgroundColor: accent, textColor: ground, label: Text(count > 9 ? '9+' : '$count'), child: const Icon(LucideIcons.bell, size: 20)),
    );
  }

  Widget _accountButton() => IconButton(onPressed: () => _panel(true), tooltip: 'Account and server', icon: const Icon(LucideIcons.circleUserRound, size: 22));

  Widget _panelHead(String title, {Widget? extra, List<Widget> actions = const []}) => Padding(
    padding: const EdgeInsets.fromLTRB(18, 8, 6, 8),
    child: Row(
      children: [
        Expanded(
          child: Row(
            children: [
              Flexible(
                child: Semantics(
                  header: true,
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
                  ),
                ),
              ),
              if (extra != null) ...[const SizedBox(width: 10), extra],
            ],
          ),
        ),
        ...actions,
        IconButton(onPressed: () => Navigator.of(context).pop(), tooltip: 'Close', icon: const Icon(LucideIcons.x, size: 20)),
      ],
    ),
  );

  /// Everything the Pi wants you to see: problems now, then its alerts. Each can be marked read or unread.
  Widget _noticePanel(Snapshot d) {
    final list = notices(d);
    final count = unread(list, read);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _panelHead(
          'Notifications',
          extra: Text(count == 0 ? 'All read' : '$count unread', style: small),
          actions: [
            IconButton(onPressed: count == 0 ? null : () => _saveRead([for (final n in list) n.id]), tooltip: 'Mark all as read', icon: const Icon(LucideIcons.checkCheck, size: 20)),
          ],
        ),
        const Divider(height: 1),
        Expanded(
          child: list.isEmpty
              ? const Padding(
                  padding: EdgeInsets.all(20),
                  child: Text('Nothing to see. Alerts from the Pi and anything that stops will show up here.', style: TextStyle(color: muted)),
                )
              : ListView(padding: const EdgeInsets.symmetric(vertical: 6), children: [for (final n in list) _noticeRow(n, read.contains(n.id))]),
        ),
        const Divider(height: 1),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
          child: Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: () {
                Navigator.of(context).pop();
                _go(3);
              },
              style: TextButton.styleFrom(foregroundColor: muted),
              child: const Text('All alerts from the last 14 days'),
            ),
          ),
        ),
      ],
    );
  }

  Widget _noticeRow(Notice n, bool isRead) {
    final colour = isRead
        ? muted
        : n.tone == 'bad'
        ? bad
        : n.tone == 'warn'
        ? warn
        : ink;
    final still = MediaQuery.disableAnimationsOf(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 10, 6, 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: AnimatedContainer(
              duration: still ? Duration.zero : const Duration(milliseconds: 200),
              width: 8,
              height: 8,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: isRead ? Colors.transparent : accent,
                border: isRead ? Border.all(color: line) : null,
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (n.tone != 'info') ...[
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Icon(LucideIcons.triangleAlert, size: 15, color: colour, semanticLabel: n.now ? 'Problem now' : 'Worth a look'),
                      ),
                      const SizedBox(width: 6),
                    ],
                    Expanded(
                      child: Text(n.text, style: TextStyle(color: colour, height: 1.35)),
                    ),
                  ],
                ),
                if (n.detail.isNotEmpty) Text(n.detail, style: small),
                const SizedBox(height: 2),
                Text(n.now ? 'Now' : ago(n.at), style: small, semanticsLabel: '${n.now ? 'Now' : ago(n.at)}${isRead ? '' : ', unread'}'),
                if (n.start != null) ...[const SizedBox(height: 8), _small('Start', LucideIcons.play, 'app.start ${n.start}', () => _act('app.start', n.start), n.text.split(' is ').first)],
              ],
            ),
          ),
          IconButton(
            onPressed: () => _saveRead(
              isRead
                  ? [
                      for (final id in read)
                        if (id != n.id) id,
                    ]
                  : [...read, n.id],
            ),
            tooltip: isRead ? 'Mark as unread' : 'Mark as read',
            icon: Icon(isRead ? LucideIcons.circleDot : LucideIcons.check, size: 18, color: muted),
          ),
        ],
      ),
    );
  }

  /// Account (password, authenticator), the server (facts, its web pages, reboot, shutdown) and signing out.
  Widget _accountPanel(Snapshot d) {
    final h = d.host;
    Widget fact(String k, String v, {bool code = false}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 9),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 110,
            child: Text(k, style: const TextStyle(color: muted)),
          ),
          Expanded(
            child: Text(v, style: code ? mono(13) : null, maxLines: 2, overflow: TextOverflow.ellipsis),
          ),
        ],
      ),
    );
    Widget label(String t) => Padding(
      padding: const EdgeInsets.only(top: 18, bottom: 4),
      child: Text(t, style: small.copyWith(fontWeight: FontWeight.w500)),
    );
    Widget page(String text, String path, IconData icon) => OutlinedButton.icon(
      onPressed: () => _visit(widget.api.server.replace(path: path)),
      icon: Icon(icon, size: 15),
      label: Text(text),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _panelHead('Account'),
        const Divider(height: 1),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(18, 0, 18, 18),
            children: [
              label('You'),
              fact('Session', 'Stays signed in for 30 days'),
              FutureBuilder(
                future: widget.api.account(),
                builder: (context, s) {
                  final on = s.data?.totp == true;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      fact(
                        'Authenticator',
                        s.data == null
                            ? '…'
                            : on
                            ? 'On · ${s.data!.backupLeft} backup codes left'
                            : 'Off',
                      ),
                      Text('${on ? 'Asked for after 5 wrong passwords in a row. ' : ''}Set up or reset on the Pi: sudo homelab-dash totp', style: small),
                    ],
                  );
                },
              ),
              ValueListenableBuilder(
                valueListenable: lockOn,
                builder: (context, on, _) => SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Fingerprint lock', style: TextStyle(fontSize: 14)),
                  subtitle: const Text('Asked for when you open the app, or come back after a minute away.', style: small),
                  value: on,
                  onChanged: (v) async {
                    final problem = await setLock(v);
                    if (problem != null && problem.isNotEmpty && mounted) _say(problem);
                  },
                ),
              ),
              const SizedBox(height: 12),
              Align(
                alignment: Alignment.centerLeft,
                child: OutlinedButton.icon(onPressed: _changePassword, icon: const Icon(LucideIcons.keyRound, size: 15), label: const Text('Change password')),
              ),
              label('Notifications'),
              NotifySettings(api: widget.api, say: _say),
              label('Server'),
              if (h != null) ...[fact('Name', h.name, code: true), fact('Model', h.model, code: true), fact('System', h.os, code: true), fact('Kernel', h.kernel, code: true)],
              if (d.uptimeS != null) fact('Up', span(d.uptimeS!), code: true),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: () {
                      Navigator.of(context).pop();
                      _go(2);
                    },
                    icon: const Icon(LucideIcons.bot, size: 15),
                    label: const Text('Daily Claude hi'),
                  ),
                  page('Widget keys', '/widgets', LucideIcons.layoutGrid),
                  page('Terminal', '/terminal', LucideIcons.squareTerminal),
                  page('Files', '/files', LucideIcons.folder),
                ],
              ),
              const SizedBox(height: 16),
              Tile(
                padding: const EdgeInsets.fromLTRB(14, 12, 12, 12),
                child: Row(
                  children: [
                    const Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Reboot the Pi'),
                          SizedBox(height: 2),
                          Text('Every app stops and starts again. Back in about two minutes.', style: small),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    _small('Reboot', LucideIcons.rotateCw, 'pi.reboot ', () => _act('pi.reboot', null, 'Reboot the Pi'), 'the Pi'),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              Tile(
                padding: const EdgeInsets.fromLTRB(14, 12, 12, 12),
                child: Row(
                  children: [
                    const Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Shut down the Pi'),
                          SizedBox(height: 2),
                          Text('Everything goes offline until someone replugs its power.', style: small),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    _small(
                      'Shut down',
                      LucideIcons.power,
                      'pi.shutdown ',
                      () => _act(
                        'pi.shutdown',
                        null,
                        'Shut down the Pi',
                        'Every app and this dashboard go offline. You can\'t turn it back on from here: someone has to unplug its power and plug it back in.',
                      ),
                      'the Pi',
                    ),
                  ],
                ),
              ),
              label('This app'),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(
                  children: [
                    const Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Updates'),
                          SizedBox(height: 2),
                          Text('Looks on GitHub for a newer Homelab and installs it from here.', style: small),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    OutlinedButton.icon(onPressed: () => checkForUpdates(context), icon: const Icon(LucideIcons.refreshCw, size: 15), label: const Text('Check for updates')),
                  ],
                ),
              ),
            ],
          ),
        ),
        const Divider(height: 1),
        Padding(
          padding: const EdgeInsets.all(12),
          child: OutlinedButton.icon(onPressed: widget.onSignOut, icon: const Icon(LucideIcons.logOut, size: 16), label: const Text('Sign out')),
        ),
      ],
    );
  }

  Future<void> _changePassword() async {
    final totp = (await widget.api.account().catchError((_) => (totp: false, backupLeft: 0))).totp;
    if (!mounted) return;
    final current = TextEditingController(), code = TextEditingController(), next = TextEditingController(), again = TextEditingController();
    var problem = '';
    var saving = false;
    final changed = await showDialog<bool>(
      context: context,
      builder: (c) => StatefulBuilder(
        builder: (c, set) => AlertDialog(
          title: const Text('Change password'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                PasswordField(
                  controller: current,
                  autofillHints: const [AutofillHints.password],
                  decoration: const InputDecoration(labelText: 'Current password'),
                ),
                if (totp) ...[
                  const SizedBox(height: 10),
                  TextField(
                    controller: code,
                    keyboardType: TextInputType.number,
                    autofillHints: const [AutofillHints.oneTimeCode],
                    decoration: const InputDecoration(labelText: 'Authenticator code'),
                  ),
                ],
                const SizedBox(height: 10),
                PasswordField(
                  controller: next,
                  autofillHints: const [AutofillHints.newPassword],
                  decoration: const InputDecoration(labelText: 'New password (10 or more)'),
                ),
                const SizedBox(height: 10),
                PasswordField(
                  controller: again,
                  autofillHints: const [AutofillHints.newPassword],
                  decoration: const InputDecoration(labelText: 'New password again'),
                ),
                const SizedBox(height: 10),
                Text(problem.isEmpty ? 'Signs out every browser and phone, this one too. Widgets keep working.' : problem, style: problem.isEmpty ? small : small.copyWith(color: bad)),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: saving ? null : () => Navigator.pop(c, false), child: const Text('Cancel')),
            FilledButton(
              onPressed: saving
                  ? null
                  : () async {
                      if (next.text.length < 10) return set(() => problem = 'The new password needs 10 characters or more.');
                      if (next.text != again.text) return set(() => problem = 'The two new passwords differ.');
                      set(() => saving = true);
                      try {
                        await widget.api.changePassword(current.text, code.text.trim(), next.text);
                        if (c.mounted) Navigator.pop(c, true);
                      } on ServerDown {
                        set(() {
                          saving = false;
                          problem = 'Server down: try again when it answers.';
                        });
                      } on ApiError catch (e) {
                        set(() {
                          saving = false;
                          problem = e.message;
                        });
                      }
                    },
              child: const Text('Change'),
            ),
          ],
        ),
      ),
    );
    for (final t in [current, code, next, again]) {
      t.dispose();
    }
    if (changed == true && mounted) {
      _say('Password changed. Sign in again with the new one.');
      widget.onSignOut(); // this phone's token ended with the change
    }
  }

  Widget _downBanner() => Container(
    margin: const EdgeInsets.only(bottom: 12),
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
    decoration: BoxDecoration(
      color: bad.withValues(alpha: 0.1),
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: bad.withValues(alpha: 0.25)),
    ),
    child: Row(
      children: [
        const Icon(LucideIcons.serverOff, size: 16, color: bad),
        const SizedBox(width: 10),
        Expanded(
          child: Text('Server down since ${_clock(downSince!)}. Showing the last reading; pull to retry.', style: const TextStyle(color: bad, fontSize: 13)),
        ),
      ],
    ),
  );

  Widget _lead(String text) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: Text(text, style: const TextStyle(color: muted, height: 1.4)),
  );

  Widget _section(String title, {String? note, int? see}) => Container(
    padding: const EdgeInsets.only(top: 20, bottom: 4),
    constraints: const BoxConstraints(minHeight: 72),
    child: Row(
      children: [
        Expanded(
          child: Semantics(
            header: true,
            child: Text.rich(
              TextSpan(
                text: title,
                children: [
                  if (note != null)
                    TextSpan(
                      text: '   $note',
                      style: small.copyWith(fontFeatures: tnum),
                    ),
                ],
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
            ),
          ),
        ),
        if (see != null)
          TextButton(
            onPressed: () => _go(see),
            style: TextButton.styleFrom(foregroundColor: muted, padding: const EdgeInsets.only(left: 12, right: 4)),
            child: const Row(mainAxisSize: MainAxisSize.min, children: [Text('See all'), Icon(LucideIcons.chevronRight, size: 16)]),
          ),
      ],
    ),
  );

  Widget _group(String title, Widget body, {String? note, int? see}) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      _section(title, note: note, see: see),
      body,
    ],
  );

  // ---- Overview: everything at a glance, each group leading to its tab. A grid of tiles; one column upright.

  List<Widget> _overview(Snapshot d) {
    final wide = isWide(context);
    final width = MediaQuery.sizeOf(context).width;
    final up = d.apps.where((a) => a.state == 'running').length;
    final readings = _readings(d);
    final most = !wide
        ? 2
        : width >= 1100
        ? 6
        : 4;
    final apps = _group('Apps', Rows([for (final a in d.apps) _appTile(a)], n: perRow(d.apps.length, most)), note: '$up of ${d.apps.length} running', see: 1);
    final sessions = _group('Claude sessions', _sessionsTile(d), see: 2);
    final manage = d.portals.isEmpty ? null : _group('Manage', _manage(d.portals), note: 'opens in the browser');
    // Upright: what you act on first, then the numbers. Alerts stay behind the bell and on their own tab.
    if (!wide) {
      return [IntrinsicHeight(child: _memoryTile(d)), apps, sessions, _group('Readings', Rows(readings, n: 2)), _group('This Pi', _piTile(d)), ?manage];
    }
    return [
      IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(flex: 3, child: _memoryTile(d)),
            const SizedBox(width: gap),
            Expanded(flex: 2, child: _piTile(d)),
          ],
        ),
      ),
      const SizedBox(height: gap),
      Rows(readings, n: perRow(readings.length, 4)),
      apps,
      Masonry([sessions, _group('Latest alerts', _alertsTile(d.alerts.take(3), _noAlerts(d)), see: 3), ?manage, if (d.host != null) _group('Host', _host(d.host!))]),
    ];
  }

  /// How the Pi itself is doing: the backup, how long it has been up, and the services the apps rely on, each state
  /// written out. What's wrong right now is in the notifications (the bell).
  Widget _piTile(Snapshot d) {
    final backingUp = d.backupRunning || busy == 'backup.run ';
    final failed = d.backupAt != null && !d.backupOk && !backingUp;
    final uptime = d.uptimeS;
    Widget line(Widget name, String value, {Color? dot}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 7),
      child: Row(
        children: [
          if (dot != null) ...[_Dot(color: dot), const SizedBox(width: 10)],
          Expanded(child: name),
          const SizedBox(width: 8),
          Text(value, style: small.copyWith(fontFeatures: tnum)),
        ],
      ),
    );
    return Tile(
      padding: const EdgeInsets.fromLTRB(16, 8, 12, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 56),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Text('Last backup'),
                      const SizedBox(height: 2),
                      _Ticker(
                        backingUp
                            ? 'Running now'
                            : d.backupAt == null
                            ? 'None yet'
                            : '${ago(d.backupAt)}${failed ? ', with errors' : ''}',
                        style: TextStyle(color: failed ? bad : muted, fontSize: 12.5, fontFeatures: tnum),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                _small(backingUp ? 'Backing up' : 'Run backup', LucideIcons.databaseBackup, 'backup.run ', () => _act('backup.run'), ''),
              ],
            ),
          ),
          const Divider(),
          const SizedBox(height: 4),
          if (uptime != null) line(const Text('Up since the last restart'), span(uptime)),
          for (final s in d.services)
            line(
              Text(s.label),
              s.active ? 'Running' : 'Stopped',
              // file sharing may be off on purpose
              dot: s.active
                  ? ok
                  : const {'cloudflared', 'docker', 'ssh'}.contains(s.name)
                  ? warn
                  : muted,
            ),
        ],
      ),
    );
  }

  /// The one hero figure: free memory, large. It decides whether another Claude session fits.
  Widget _memoryTile(Snapshot d) {
    final free = size(d.freeMb).split(' ');
    final trend = live.length > 2 ? live : d.memoryTrend;
    return Tile(
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const _Label(LucideIcons.memoryStick, 'Memory free'),
          const SizedBox(height: 14),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                _Ticker(free.first, style: mono(44, weight: 600, color: d.lowMemory ? bad : ink).copyWith(height: 1, letterSpacing: -1.5)),
                const SizedBox(width: 8),
                Text(
                  '${free.last} of ${size(d.totalMb)}',
                  style: const TextStyle(color: muted, fontSize: 15, fontFeatures: tnum),
                ),
              ],
            ),
          ),
          const SizedBox(height: 6),
          Text(d.lowMemory ? 'Low: stop a session before starting another' : '${size(d.usedMb)} in use', style: d.lowMemory ? small.copyWith(color: bad) : small),
          const Spacer(),
          const SizedBox(height: 12),
          SizedBox(
            height: 34,
            width: double.infinity,
            child: ExcludeSemantics(child: CustomPaint(painter: _Trend([(trend, accent)]))),
          ),
          const SizedBox(height: 12),
          _MemoryBar(d: d),
        ],
      ),
    );
  }

  List<Widget> _readings(Snapshot d) {
    final h = d.host, net = d.net;
    return [
      _reading(LucideIcons.thermometer, 'Temperature', '${d.tempC} °C', d.tempC < 60 ? 'Cool' : 'Hot: check the fan', alarm: d.tempC >= 60, graph: [(d.tempTrend, accent)]),
      if (d.fan case final f?) _fanTile(f),
      if (h != null) _reading(LucideIcons.cpu, 'CPU load', '${h.cpuPct}%', '${h.load.isEmpty ? 0 : h.load.first.toStringAsFixed(2)} over ${h.cpus} cores', graph: [(d.loadTrend, accent)]),
      _reading(
        LucideIcons.hardDrive,
        'Storage used',
        '${d.diskUsedPct}%',
        d.diskErrors > 0
            ? '${d.diskErrors} disk errors'
            : d.diskGb == null
            ? 'No disk errors'
            : 'of ${d.diskGb} GB, no errors',
        alarm: d.diskErrors > 0,
        level: d.diskUsedPct / 100,
      ),
      if (net != null) _reading(LucideIcons.arrowDownUp, 'Network', rate(net.rx), 'in, ${rate(net.tx)} out', graph: [(d.txTrend, muted), (d.rxTrend, accent)]),
    ];
  }

  Widget _fanTile(Fan f) => Tile(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const _Label(LucideIcons.fan, 'Fan'),
        const SizedBox(height: 12),
        _Ticker(f.on ? 'On' : 'Off', style: mono(24, weight: 600)),
        const SizedBox(height: 3),
        Text(f.note, maxLines: 2, overflow: TextOverflow.ellipsis, style: small),
        const Spacer(),
        const SizedBox(height: 12),
        SizedBox(
          width: double.infinity,
          child: SegmentedButton<String>(
            segments: const [ButtonSegment(value: 'auto', label: Text('Auto')), ButtonSegment(value: 'on', label: Text('On')), ButtonSegment(value: 'off', label: Text('Off'))],
            selected: {busy.startsWith('fan.set ') ? busy.substring(8) : f.mode},
            showSelectedIcon: false,
            onSelectionChanged: busy.isNotEmpty ? null : (v) => _act('fan.set', v.first),
            style: SegmentedButton.styleFrom(
              padding: EdgeInsets.zero,
              textStyle: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500),
              side: const BorderSide(color: line),
              foregroundColor: muted,
              selectedForegroundColor: ground,
              selectedBackgroundColor: accent,
            ),
          ),
        ),
      ],
    ),
  );

  Widget _reading(IconData icon, String label, String value, String note, {bool alarm = false, List<(List<double>, Color)>? graph, double? level}) => Tile(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _Label(icon, label),
        const SizedBox(height: 12),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: _Ticker(
            value,
            style: mono(24, weight: 600),
            units: const TextStyle(color: muted, fontSize: 14, fontWeight: FontWeight.w500),
          ),
        ),
        const SizedBox(height: 3),
        Text(
          note,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: alarm ? small.copyWith(color: bad) : small,
        ),
        const Spacer(),
        if (graph != null) ...[
          const SizedBox(height: 12),
          SizedBox(
            height: 26,
            width: double.infinity,
            child: ExcludeSemantics(child: CustomPaint(painter: _Trend(graph))),
          ),
        ],
        if (level != null) ...[
          const SizedBox(height: 12),
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: ExcludeSemantics(
              child: LinearProgressIndicator(value: level, minHeight: 6, borderRadius: BorderRadius.circular(3), backgroundColor: line, color: alarm ? bad : accent),
            ),
          ),
        ],
      ],
    ),
  );

  /// One app. A tap opens it (its public address, else its port on the Pi); holding it, or the trailing button on
  /// the Apps tab, brings up start, stop, restart and logs. One that can't be opened shows those straight away.
  Widget _appTile(App a, {bool full = false}) {
    final link = a.link(widget.api.server);
    final openable = link != null && a.running;
    final working = busy.startsWith('app.') && busy.endsWith(' ${a.id}');
    final where = a.url != null
        ? Uri.parse(a.url!).host
        : a.port != null
        ? 'Port ${a.port} on the Pi'
        : a.protected
        ? 'Always on'
        : null;
    return Tile(
      onTap: working
          ? null
          : openable
          ? () => _open(a)
          : () => _appSheet(a),
      onLongPress: working ? null : () => _appSheet(a),
      padding: full ? const EdgeInsets.fromLTRB(16, 12, 4, 12) : const EdgeInsets.fromLTRB(14, 12, 12, 12),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              _Dot(color: _appColour(a.state), pulse: working),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      a.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w500),
                    ),
                    const SizedBox(height: 3),
                    FittedBox(
                      fit: BoxFit.scaleDown, // one line, whatever the text size
                      alignment: Alignment.centerLeft,
                      child: _Ticker(
                        full || a.state == 'running' ? _detail(a) : _word(a.state), // a problem says only what it is
                        style: TextStyle(color: a.state == 'running' ? muted : _appColour(a.state), fontSize: 12.5, fontFeatures: tnum),
                      ),
                    ),
                    if (full && where != null) ...[const SizedBox(height: 1), Text(where, maxLines: 1, overflow: TextOverflow.ellipsis, style: small)],
                  ],
                ),
              ),
              const SizedBox(width: 6),
              if (working) const _Spinner() else if (openable) Icon(LucideIcons.arrowUpRight, size: full ? 20 : 17, color: accent, semanticLabel: 'Open ${a.name}'),
              if (full) IconButton(tooltip: 'Actions for ${a.name}', onPressed: working ? null : () => _appSheet(a), icon: const Icon(LucideIcons.ellipsisVertical, size: 18)),
            ],
          ),
          // every container of the app; a single one is the app itself, shown above
          if (full && a.containers.length > 1)
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 6, 12, 6),
              child: Column(
                children: [
                  const Divider(),
                  const SizedBox(height: 6),
                  for (final p in a.containers)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: small),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            p.state == 'running' ? size(p.memMb) : _word(p.state),
                            style: small.copyWith(color: p.state == 'running' ? muted : _appColour(p.state), fontFeatures: tnum),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  String _detail(App a) => a.running ? '${_word(a.state)} · ${size(a.memMb)}' : _word(a.state);

  /// Start, stop, restart and logs for one app. Stop and restart still ask first; Tailscale can't be stopped.
  Future<void> _appSheet(App a) async {
    final link = a.link(widget.api.server);
    Widget item(BuildContext c, IconData icon, String label, String value, {String? sub}) => ListTile(
      leading: Icon(icon, size: 20, color: ink),
      title: Text(label, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w500)),
      subtitle: sub == null ? null : Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: small),
      minTileHeight: 56,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      onTap: () => Navigator.pop(c, value),
    );
    final pick = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (c) => ListView(
        shrinkWrap: true,
        padding: EdgeInsets.fromLTRB(8, 0, 8, 16 + MediaQuery.paddingOf(c).bottom),
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    _Dot(color: _appColour(a.state)),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(a.name, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                Text(_detail(a), style: small),
              ],
            ),
          ),
          if (link != null && a.running) item(c, LucideIcons.externalLink, 'Open', 'open', sub: '$link'),
          if (a.state == 'stopped') item(c, LucideIcons.play, 'Start', 'start'),
          if (a.state != 'stopped' && !a.protected) item(c, LucideIcons.rotateCw, 'Restart', 'restart'),
          if (a.running && !a.protected) item(c, LucideIcons.circleStop, 'Stop', 'stop'),
          item(c, LucideIcons.scrollText, 'Logs', 'logs'),
          if (a.protected)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
              child: Text('${a.name} keeps the dashboard reachable, so it can\'t be stopped from here.', style: small),
            ),
        ],
      ),
    );
    if (pick == null || !mounted) return;
    switch (pick) {
      case 'open':
        _open(a);
      case 'start':
        await _act('app.start', a.id);
      case 'restart':
        await _act('app.restart', a.id, 'Restart ${a.name}');
      case 'stop':
        await _act('app.stop', a.id, 'Stop ${a.name}');
      default:
        await _logs(a);
    }
  }

  /// Rows inside one tile, with hairlines between them.
  Widget _list(List<Widget> rows, {Widget? empty, Widget? footer, String? title}) => Tile(
    padding: const EdgeInsets.fromLTRB(16, 4, 12, 4),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (title != null)
          Padding(
            padding: const EdgeInsets.only(top: 12, bottom: 4),
            child: Semantics(
              header: true,
              child: Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
            ),
          ),
        if (rows.isEmpty && empty != null) Padding(padding: const EdgeInsets.symmetric(vertical: 14), child: empty),
        for (final (i, r) in rows.indexed) ...[if (i > 0) const Divider(), r],
        if (footer != null) ...[const Divider(), footer],
      ],
    ),
  );

  Widget _sessionsTile(Snapshot d) {
    final hi = d.claudeHi;
    // what is open or ready now; the projects that are off are on the Sessions tab
    final ready = d.sessions.where((p) => p.running && !d.live.any((l) => l.managed && l.project == p.name));
    return _list(
      [for (final s in d.live.take(5)) _liveRow(s), for (final s in ready) _sessionRow(s)],
      empty: const Text('None open. Start one for a project on the Sessions tab.', style: TextStyle(color: muted)),
      footer: hi == null
          ? null
          : InkWell(
              onTap: () => _go(2),
              borderRadius: BorderRadius.circular(12),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 48),
                child: Row(
                  children: [
                    Icon(LucideIcons.send, size: 15, color: hi.running ? accent : muted),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        hi.running
                            ? 'Saying hi from every account'
                            : '${hi.daily == null ? 'Hi sender off' : 'Says hi daily at ${hi.daily}'}${hi.lastAt == null ? '' : ', last ${ago(hi.lastAt)} (${hi.lastText})'}',
                        style: small,
                      ),
                    ),
                  ],
                ),
              ),
            ),
    );
  }

  Widget _alertsTile(Iterable<({String text, int at, bool attention, String detail})> alerts, String empty) =>
      _list([for (final a in alerts) _alertRow(a)], empty: Text(empty, style: const TextStyle(color: muted)));

  /// When Alerts was last cleared, if within the 14 days the list covers; else 0.
  int _cleared(Snapshot d) => DateTime.now().millisecondsSinceEpoch ~/ 1000 - d.alertsCleared < 14 * 86400 ? d.alertsCleared : 0;
  String _noAlerts(Snapshot d) => _cleared(d) > 0 ? 'Nothing new since you cleared them ${ago(_cleared(d))}.' : 'No alerts in the last 14 days.';

  /// Links to the sites that run the rest of the setup, by group. Plain Lucide marks: no icons fetched from them.
  Widget _manage(List<Portal> portals) {
    final groups = <String, List<Portal>>{};
    for (final p in portals) {
      (groups[p.group] ??= []).add(p);
    }
    final blocks = [
      for (final MapEntry(key: group, value: list) in groups.entries)
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (group.isNotEmpty) ...[Text(group, style: small), const SizedBox(height: 8)],
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final p in list)
                  OutlinedButton(
                    onPressed: () => _visit(Uri.parse(p.url)),
                    style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 12)),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(_portalIcon(p.id), size: 16, color: accent),
                        const SizedBox(width: 8),
                        Text(p.name),
                      ],
                    ),
                  ),
              ],
            ),
          ],
        ),
    ];
    return Tile(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
      // groups side by side when the tile spans a tablet, else one under another
      child: LayoutBuilder(
        builder: (context, box) => box.maxWidth >= 640
            ? Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (final (i, b) in blocks.indexed) ...[if (i > 0) const SizedBox(width: 16), Expanded(child: b)],
                ],
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (final (i, b) in blocks.indexed) ...[if (i > 0) const SizedBox(height: 14), b],
                ],
              ),
      ),
    );
  }

  Widget _host(Host h) {
    final facts = [
      if (h.name.isNotEmpty) ('Name', h.name),
      if (h.model.isNotEmpty) ('Model', h.model),
      if (h.os.isNotEmpty) ('System', h.os),
      if (h.kernel.isNotEmpty) ('Kernel', h.kernel),
      ('Processor', '${h.cpus} cores'),
    ];
    return Tile(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: Column(
        children: [
          for (final (k, v) in facts)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(width: 84, child: Text(k, style: small)),
                  Expanded(child: Text(v, style: k == 'Kernel' ? mono(12.5, weight: 400) : const TextStyle(fontSize: 13.5, height: 1.35))),
                ],
              ),
            ),
        ],
      ),
    );
  }

  // ---- Apps: every app as a tile to open, with its controls a hold away; then the management sites.

  List<Widget> _apps(Snapshot d) {
    final up = d.apps.where((a) => a.state == 'running').length;
    final boxes = [for (final a in d.apps) ...a.containers];
    final width = MediaQuery.sizeOf(context).width;
    return [
      _lead(
        '$up of ${d.apps.length} apps running${boxes.isEmpty ? '' : ', ${boxes.where((p) => p.state != 'stopped').length} of ${boxes.length} containers'}. Tap one to open it, or use its menu for everything else.',
      ),
      Rows(
        [for (final a in d.apps) _appTile(a, full: true)],
        n: !isWide(context)
            ? 1
            : width >= 1100
            ? 3
            : 2,
      ),
    ];
  }

  // ---- Sessions.

  List<Widget> _sessions(Snapshot d) {
    final projects = [...d.sessions.where((s) => s.running), ...d.sessions.where((s) => !s.running)]; // the ones that are on come first
    return [
      _lead('${d.claudeCount == 0 ? 'None running' : '${d.claudeCount} running, using ${size(d.claudeMb)}'}. ${size(d.freeMb)} of memory free${d.lowMemory ? ': stop one first' : ''}.'),
      if (d.live.isNotEmpty) ...[
        _list([for (final s in d.live) _liveRow(s)], title: 'Open now'),
        const SizedBox(height: gap),
      ],
      if (d.past case final past?) ...[
        _list(
          [for (final s in allPast ? past : past.take(8)) _pastRow(s)],
          title: 'Stopped',
          empty: const Text('Sessions you close show up here.', style: TextStyle(color: muted)),
          footer: past.length <= 8
              ? null
              : TextButton(onPressed: () => setState(() => allPast = !allPast), child: Text(allPast ? 'Show fewer' : 'Show all ${past.length}')),
        ),
        const SizedBox(height: gap),
      ],
      Masonry([
        _list(
          [for (final s in projects) _sessionRow(s)],
          title: 'Projects',
          empty: const Text('No projects in ~/repos on the Pi yet.', style: TextStyle(color: muted)),
        ),
        if (d.claudeHi != null) _hiSender(d.claudeHi!),
      ], min: 340),
    ];
  }

  /// A session that is not open now. Start goes on where it left off, with Remote Control on.
  Widget _pastRow(PastSession s) => _Row(
    dot: muted.withValues(alpha: 0.45),
    name: s.name,
    detail: '${s.where == '~' ? 'Home folder' : s.where}, ${s.gone ? 'folder deleted' : ago(s.lastAt)}',
    detailColour: muted,
    trailing: s.gone ? null : _small('Start', LucideIcons.play, 'past.start ${s.id}', () => _act('past.start', s.id), s.name, quiet: true),
  );

  /// A Claude session open on the Pi now, wherever it was started.
  Widget _liveRow(LiveSession s) => _Row(
    dot: ok,
    name: s.name,
    detail: '${s.where == '~' ? 'Home folder' : s.where}, opened ${ago(s.startedAt)}',
    detailColour: muted,
    trailing: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(s.busy ? 'Working' : 'Idle', style: small.copyWith(color: s.busy ? ok : muted)),
            Text(size(s.memMb), style: small.copyWith(fontFeatures: tnum)),
          ],
        ),
        const SizedBox(width: 8),
        _small('Stop', LucideIcons.circleStop, 'live.stop ${s.id}', () => _act('live.stop', s.id, 'Stop ${s.name}'), s.name),
      ],
    ),
  );

  /// Says hi from every Claude account on the Pi so each one's 5-hour window starts: now, or every day at a set time.
  Widget _hiSender(ClaudeHi hi) {
    final sending = hi.running || busy == 'claude.hi ';
    final parts = hi.lastText.split('/');
    final last = hi.lastAt == null
        ? "It hasn't run yet."
        : 'Last run ${ago(hi.lastAt)}: ${hi.lastOk == true ? (parts.last == '1'
                    ? 'the account said hi'
                    : parts.last == '2'
                    ? 'both accounts said hi'
                    : 'all ${parts.last} accounts said hi') : '${parts.first} of ${parts.last} accounts said hi; check the logins'}.';
    return Tile(
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            header: true,
            child: const Text('Daily Claude hi', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
          ),
          const SizedBox(height: 6),
          const Text("Says a short hi from each Claude account on the Pi, so each account's 5-hour window starts counting. Every account has its own time.", style: TextStyle(color: muted, height: 1.4)),
          const SizedBox(height: 16),
          FilledButton.icon(
            onPressed: sending || busy.isNotEmpty ? null : () => _act('claude.hi'),
            icon: _Swap(
              child: sending ? const _Spinner(key: ValueKey('busy'), color: ground) : const Icon(LucideIcons.send, size: 17, key: ValueKey('send')),
            ),
            label: Text(sending ? 'Saying hi' : 'Send hi now'),
          ),
          const SizedBox(height: 10),
          if (hi.accounts.isNotEmpty) ...[
            for (final a in hi.accounts) _hiAccount(a),
          ] else
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: busy.isNotEmpty ? null : () => _pickHiTime(hi),
                    style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48)),
                    icon: const Icon(LucideIcons.clock, size: 16),
                    label: Text(hi.at == null ? 'Set a daily time' : 'Every day at ${hi.at}'),
                  ),
                ),
                if (hi.at != null) ...[
                  const SizedBox(width: 8),
                  TextButton(
                    onPressed: busy.isNotEmpty ? null : () => _act('claude.schedule', 'off'),
                    style: TextButton.styleFrom(minimumSize: const Size(64, 48)),
                    child: const Text('Turn off'),
                  ),
                ],
              ],
            ),
          const SizedBox(height: 10),
          Text('${hi.daily == null ? 'Off: no daily time.' : "Times are the Pi's."} $last', style: small),
        ],
      ),
    );
  }

  /// One Claude account: its name, its own daily time, and when it last said hi.
  Widget _hiAccount(HiAccount a) {
    final said = a.lastAt == null ? null : '${a.lastOk == true ? 'Said hi' : 'Failed'} ${ago(a.lastAt)}';
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Account ${a.number}', style: const TextStyle(fontWeight: FontWeight.w500)),
          if (a.label.isNotEmpty) Text(a.label, style: small, maxLines: 1, overflow: TextOverflow.ellipsis),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: busy.isNotEmpty ? null : () => _pickHiTime(null, a),
                  style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48)),
                  icon: const Icon(LucideIcons.clock, size: 16),
                  label: Text(a.at == null ? 'Set a daily time' : 'Every day at ${a.at}'),
                ),
              ),
              if (a.at != null) ...[
                const SizedBox(width: 8),
                TextButton(
                  onPressed: busy.isNotEmpty ? null : () => _act('claude.schedule', '${a.number}=off'),
                  style: TextButton.styleFrom(minimumSize: const Size(64, 48)),
                  child: const Text('Turn off'),
                ),
              ],
            ],
          ),
          if (said != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(said, style: small.copyWith(color: a.lastOk == true ? muted : bad))),
        ],
      ),
    );
  }

  /// The time for one account ([a]), or, from a helper that predates per-account times, for all of them ([hi]).
  Future<void> _pickHiTime(ClaudeHi? hi, [HiAccount? a]) async {
    final now = (a?.at ?? hi?.at)?.split(':');
    final picked = await showTimePicker(
      context: context,
      initialTime: now == null ? const TimeOfDay(hour: 8, minute: 0) : TimeOfDay(hour: int.parse(now[0]), minute: int.parse(now[1])),
      helpText: a == null ? 'Say hi every day at' : 'Account ${a.number} says hi every day at',
    );
    if (picked == null || !mounted) return;
    String two(int n) => n.toString().padLeft(2, '0');
    await _act('claude.schedule', '${a == null ? '' : '${a.number}='}${two(picked.hour)}:${two(picked.minute)}');
  }

  Widget _sessionRow(Session s) => _Row(
    dot: s.starting
        ? warn
        : s.running
        ? ok
        : muted.withValues(alpha: 0.45),
    pulse: s.starting,
    name: s.name,
    detail: s.starting
        ? 'Starting'
        : s.running
        ? 'Ready · ${size(s.memMb)}'
        : 'Off',
    detailColour: s.starting ? warn : muted,
    trailing: s.running
        ? _small('Stop', LucideIcons.circleStop, 'session.stop ${s.name}', () => _act('session.stop', s.name, 'Stop ${s.name}'), s.name)
        : _small('Start', LucideIcons.play, 'session.start ${s.name}', () => _act('session.start', s.name), s.name, quiet: true),
  );

  // ---- Alerts.

  List<Widget> _alerts(Snapshot d) {
    final attention = d.alerts.where((a) => a.attention).length;
    final span = _cleared(d) > 0 ? 'since you cleared them ${ago(_cleared(d))}' : 'in the last 14 days';
    return [
      _lead('${d.alerts.isEmpty ? _noAlerts(d) : '${d.alerts.length} $span${attention > 0 ? ', $attention worth a look' : ''}. The same alerts go to Discord.'} Which ones reach your phone is set in Account.'),
      // a list of sentences reads best at a sentence's width, not across a tablet
      Align(
        alignment: Alignment.topLeft,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    _small('History', LucideIcons.history, 'alerts.history', _history, ''),
                    if (d.alerts.isNotEmpty) _small('Clear', LucideIcons.eraser, 'alerts.clear', _clearAlerts, 'alerts'),
                  ],
                ),
              ),
              _alertsTile(d.alerts, _noAlerts(d)),
            ],
          ),
        ),
      ),
    ];
  }

  /// Alerts starts over here and on the web; the history keeps them.
  Future<void> _clearAlerts() async {
    HapticFeedback.lightImpact();
    setState(() => busy = 'alerts.clear');
    try {
      await widget.api.clearAlerts();
      await _refresh();
      if (mounted) _say('Alerts cleared. They are still in History.');
    } on LoggedOut {
      (widget.onExpired ?? widget.onSignOut)();
    } on ApiError catch (e) {
      if (mounted) _say(e.message);
    } finally {
      if (mounted) setState(() => busy = '');
    }
  }

  /// Every alert the Pi kept, cleared ones included, with the date and time of each.
  Future<void> _history() async {
    setState(() => busy = 'alerts.history');
    try {
      final log = await widget.api.alertHistory();
      if (!mounted) return;
      setState(() => busy = '');
      await Navigator.push(
        context,
        MaterialPageRoute<void>(
          builder: (_) => Scaffold(
            appBar: AppBar(title: const Text('Alert history'), backgroundColor: ground, surfaceTintColor: Colors.transparent),
            body: SafeArea(
              top: false,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  Align(
                    alignment: Alignment.topLeft,
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 760),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          _lead(log.isEmpty ? 'No alerts in the last 60 days.' : '${log.length} in the last 60 days, cleared ones included.'),
                          if (log.isNotEmpty) _list([for (final a in log) _alertRow(a, full: true)]),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    } on LoggedOut {
      (widget.onExpired ?? widget.onSignOut)();
    } on ApiError catch (e) {
      if (mounted) _say(e.message);
    } finally {
      if (mounted) setState(() => busy = '');
    }
  }

  /// [full]: the history's row, with the date and time instead of "2 h ago".
  Widget _alertRow(({String text, int at, bool attention, String detail}) a, {bool full = false}) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 12),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 26,
          child: a.attention ? const Icon(LucideIcons.triangleAlert, size: 16, color: warn, semanticLabel: 'Worth a look') : const Icon(LucideIcons.bell, size: 16, color: muted),
        ),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(a.text, style: TextStyle(color: a.attention ? warn : ink, height: 1.35)),
              if (a.detail.isNotEmpty) Text(a.detail, style: small),
            ],
          ),
        ),
        const SizedBox(width: 10),
        Text(full ? when(a.at) : ago(a.at), style: small),
      ],
    ),
  );

  /// [quiet]: no outline, for a button that repeats down a list.
  Widget _small(String label, IconData icon, String key, VoidCallback run, String name, {bool quiet = false}) {
    final working = busy == key;
    final press = busy.isNotEmpty ? null : run;
    final mark = _Swap(
      child: working ? const _Spinner(key: ValueKey('busy')) : Icon(icon, size: 15, key: ValueKey(icon)),
    );
    final text = Text(label, semanticsLabel: label.endsWith(name) ? label : '$label $name');
    return quiet
        ? TextButton.icon(
            onPressed: press,
            icon: mark,
            label: text,
            style: TextButton.styleFrom(minimumSize: const Size(48, 48), foregroundColor: ink),
          )
        : OutlinedButton.icon(onPressed: press, icon: mark, label: text);
  }
}

IconData _portalIcon(String id) => switch (id) {
  'cloudflare' => LucideIcons.cloud,
  'zerotrust' => LucideIcons.shieldCheck,
  'tailscale' => LucideIcons.network,
  'vercel' => LucideIcons.triangle,
  'neon' => LucideIcons.database,
  'github' => LucideIcons.gitBranch,
  'claude' => LucideIcons.bot,
  'playconsole' => LucideIcons.play,
  _ => LucideIcons.externalLink,
};

Color _appColour(String state) => state == 'running'
    ? ok
    : state == 'unhealthy'
    ? warn
    : bad;
String _word(String state) => '${state[0].toUpperCase()}${state.substring(1)}';

/// The server mark: the accent server icon on a raised square.
class _Mark extends StatelessWidget {
  const _Mark({required this.size});
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(
      color: raised,
      borderRadius: BorderRadius.circular(size * 0.3),
      border: Border.all(color: line),
    ),
    child: Icon(LucideIcons.server, size: size * 0.5, color: accent),
  );
}

/// A tile's name: a small icon and a muted label.
class _Label extends StatelessWidget {
  const _Label(this.icon, this.text);
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Icon(icon, size: 15, color: muted),
      const SizedBox(width: 8),
      Expanded(
        child: Text(
          text,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(color: muted, fontSize: 13, fontWeight: FontWeight.w500),
        ),
      ),
    ],
  );
}

/// One line in a list: a state light, a name, a written state, and an optional control.
class _Row extends StatelessWidget {
  const _Row({required this.dot, required this.name, required this.detail, required this.detailColour, this.trailing, this.pulse = false});
  final Color dot, detailColour;
  final String name, detail;
  final Widget? trailing;
  final bool pulse;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
    constraints: const BoxConstraints(minHeight: 60),
    child: Row(
      children: [
        _Dot(color: dot, pulse: pulse),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                name,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontWeight: FontWeight.w500),
              ),
              const SizedBox(height: 2),
              _Ticker(
                detail,
                style: TextStyle(color: detailColour, fontSize: 12.5, fontFeatures: tnum),
              ),
            ],
          ),
        ),
        if (trailing != null) ...[const SizedBox(width: 8), trailing!],
      ],
    ),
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
    final sessions = d.claudeMb;
    final parts = [
      for (final a in apps) (key: a.id, mb: a.running ? a.memMb : 0, colour: colours[a.id]!),
      (key: 'system', mb: d.systemMb, colour: systemColour),
      (key: 'sessions', mb: sessions, colour: sessionsColour),
    ];
    final top = [...d.apps.where((a) => a.running)]..sort((a, b) => b.memMb.compareTo(a.memMb));
    final rest = top.skip(3).fold<int>(0, (sum, a) => sum + a.memMb);
    final still = MediaQuery.disableAnimationsOf(context);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ExcludeSemantics(
          child: TweenAnimationBuilder<List<double>>(
            tween: _Lerp(end: [for (final p in parts) p.mb.toDouble()]),
            duration: still ? Duration.zero : const Duration(milliseconds: 600),
            curve: Curves.easeOutCubic,
            builder: (_, mbs, _) => SizedBox(
              height: 8,
              width: double.infinity,
              child: CustomPaint(painter: _Bar(mbs, [for (final p in parts) p.colour], d.totalMb)),
            ),
          ),
        ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 14,
          runSpacing: 6,
          children: [
            for (final a in top.take(3)) _Key(colours[a.id]!, a.name, size(a.memMb)),
            if (rest + d.systemMb > 0) _Key(systemColour, top.length > 3 ? 'System and ${top.length - 3} more' : 'System', size(rest + d.systemMb)),
            if (sessions > 0) _Key(sessionsColour, 'Claude sessions', size(sessions)),
          ],
        ),
      ],
    );
  }
}

/// Moves each slice from where it was to its new size.
class _Lerp extends Tween<List<double>> {
  _Lerp({super.end});

  @override
  List<double> lerp(double t) => begin == null || begin!.length != end!.length ? end! : [for (final (i, e) in end!.indexed) begin![i] + (e - begin![i]) * t];
}

class _Bar extends CustomPainter {
  _Bar(this.mbs, this.colours, this.total);
  final List<double> mbs;
  final List<Color> colours;
  final int total;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    canvas.clipRRect(RRect.fromRectAndRadius(rect, const Radius.circular(4)));
    canvas.drawRect(rect, Paint()..color = raised);
    final width = math.max(0.0, size.width - mbs.where((m) => m >= 1).length * 2);
    var x = 0.0;
    for (final (i, mb) in mbs.indexed) {
      if (mb <= 0) continue;
      final w = width * mb / total;
      canvas.drawRect(Rect.fromLTWH(x, 0, w, size.height), Paint()..color = colours[i]);
      x += w + (mb >= 1 ? 2 : 0);
    }
  }

  @override
  bool shouldRepaint(_Bar old) => true;
}

class _Key extends StatelessWidget {
  const _Key(this.colour, this.name, this.value);
  final Color colour;
  final String name, value;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        width: 7,
        height: 7,
        decoration: BoxDecoration(color: colour, shape: BoxShape.circle),
      ),
      const SizedBox(width: 6),
      Text(name, style: const TextStyle(fontSize: 12)),
      const SizedBox(width: 4),
      Text(
        value,
        style: const TextStyle(fontSize: 12, color: muted, fontFeatures: tnum),
      ),
    ],
  );
}

/// On its side: Material's navigation rail, with the same badges as the tab bar.
class _Rail extends StatelessWidget {
  const _Rail({required this.index, required this.onTap, required this.badges, required this.leading});
  final int index;
  final ValueChanged<int> onTap;
  final List<int> badges;
  final Widget leading;

  @override
  Widget build(BuildContext context) => NavigationRail(
    selectedIndex: index,
    onDestinationSelected: onTap,
    scrollable: true, // a phone on its side has about 400 points of height
    minWidth: 84,
    leading: leading,
    destinations: [
      for (final (i, (label, icon)) in _tabs.indexed)
        NavigationRailDestination(
          icon: Badge(isLabelVisible: badges[i] > 0, label: Text('${badges[i]}'), child: Icon(icon)),
          label: Text(label, semanticsLabel: badges[i] > 0 ? '$label, ${badges[i]} need attention' : label),
          padding: const EdgeInsets.symmetric(vertical: 4),
        ),
    ],
  );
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
    final bar = SafeArea(
      top: false,
      minimum: const EdgeInsets.only(bottom: 10),
      child: _Narrow(
        child: Container(
          height: 64,
          margin: const EdgeInsets.symmetric(horizontal: 16),
          padding: const EdgeInsets.all(5),
          decoration: BoxDecoration(
            color: surface,
            borderRadius: BorderRadius.circular(24),
            border: Border.all(color: line),
            boxShadow: const [BoxShadow(color: Color(0xB3000000), blurRadius: 28, offset: Offset(0, 10))],
          ),
          child: Stack(
            children: [
              AnimatedAlign(
                duration: still ? Duration.zero : const Duration(milliseconds: 340),
                curve: Curves.easeOutCubic,
                alignment: Alignment(-1 + 2 * index / (_tabs.length - 1), 0),
                child: FractionallySizedBox(
                  widthFactor: 1 / _tabs.length,
                  heightFactor: 1,
                  child: DecoratedBox(
                    decoration: BoxDecoration(color: accent.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(19)),
                  ),
                ),
              ),
              Row(
                children: [
                  for (final (i, (label, icon)) in _tabs.indexed)
                    Expanded(
                      child: Semantics(
                        selected: i == index,
                        button: true,
                        label: badges[i] > 0 ? '$label, ${badges[i]} need attention' : label,
                        excludeSemantics: true,
                        child: InkWell(
                          borderRadius: BorderRadius.circular(19),
                          onTap: () => onTap(i),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              AnimatedScale(
                                scale: i == index ? 1.08 : 1,
                                duration: still ? Duration.zero : const Duration(milliseconds: 240),
                                curve: Curves.easeOutCubic,
                                child: Badge(
                                  isLabelVisible: badges[i] > 0,
                                  label: Text('${badges[i]}'),
                                  child: Icon(icon, size: 20, color: i == index ? accent : muted),
                                ),
                              ),
                              const SizedBox(height: 3),
                              AnimatedDefaultTextStyle(
                                duration: still ? Duration.zero : const Duration(milliseconds: 200),
                                style: TextStyle(fontFamily: 'Rubik', fontSize: 11.5, color: i == index ? ink : muted, fontWeight: i == index ? FontWeight.w600 : FontWeight.w400),
                                child: Text(label),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    // the page fades out behind the bar, so nothing shows through around it
    return Stack(
      children: [
        const Positioned.fill(
          child: IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0x000B0B0C), Color(0xF20B0B0C), ground], stops: [0, 0.45, 1]),
              ),
            ),
          ),
        ),
        Padding(padding: const EdgeInsets.only(top: 22), child: bar),
      ],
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
        opacity: CurvedAnimation(
          parent: a,
          curve: const Interval(0.35, 1, curve: Curves.easeOut),
        ),
        child: ScaleTransition(
          scale: Tween(begin: 0.98, end: 1.0).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic)),
          child: child,
        ),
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
  Widget build(BuildContext context) => AnimatedSwitcher(duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 150), child: child);
}

/// A value that rolls in when it changes, so a fresh reading is noticeable without shouting.
class _Ticker extends StatelessWidget {
  const _Ticker(this.text, {required this.style, this.units});
  final String text;
  final TextStyle style;
  final TextStyle? units; // when given, words and units are set smaller beside the figures: "41 °C", "12 h 31 min"

  @override
  Widget build(BuildContext context) => AnimatedSwitcher(
    duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 380),
    switchInCurve: Curves.easeOutCubic,
    switchOutCurve: Curves.easeInCubic,
    layoutBuilder: (current, previous) => Stack(alignment: Alignment.centerLeft, children: [...previous, ?current]),
    transitionBuilder: (child, a) => ClipRect(
      child: FadeTransition(
        opacity: a,
        child: SlideTransition(
          position: Tween(begin: const Offset(0, 0.45), end: Offset.zero).animate(a),
          child: child,
        ),
      ),
    ),
    child: units == null || !text.contains(RegExp(r'\d'))
        ? Text(text, key: ValueKey(text), style: style)
        : Text.rich(
            key: ValueKey(text),
            TextSpan(
              children: [for (final m in RegExp(r'\d[\d.,:]*|[^\d]+').allMatches(text)) TextSpan(text: m[0], style: RegExp(r'^\d').hasMatch(m[0]!) ? style : units)],
            ),
            style: style,
          ),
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
    child: Stack(
      clipBehavior: Clip.none,
      alignment: Alignment.center,
      children: [
        AnimatedBuilder(
          animation: ring,
          builder: (_, _) => ring.isAnimating
              ? Transform.scale(
                  scale: 1 + Curves.easeOutCubic.transform(ring.value) * 1.8,
                  child: Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(color: widget.color.withValues(alpha: 0.7 * (1 - ring.value)), width: 1.2),
                    ),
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
      ],
    ),
  );
}

/// Keeps a column phone-sized and centred on a wide screen instead of stretching it across.
class _Narrow extends StatelessWidget {
  const _Narrow({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => Center(
    heightFactor: 1,
    child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 600), child: child),
  );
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

/// Sparklines, newest on the right, sharing one scale. The last series is the main one and gets a soft fill.
class _Trend extends CustomPainter {
  _Trend(this.lines);
  final List<(List<double>, Color)> lines;

  @override
  void paint(Canvas canvas, Size size) {
    final all = [for (final (v, _) in lines) ...v];
    if (all.length < 2) return; // history is empty right after the Pi restarts, and on older helpers
    final low = all.reduce(math.min), high = all.reduce(math.max);
    for (final (i, (values, colour)) in lines.indexed) {
      if (values.length < 2) continue;
      final path = Path();
      for (final (k, v) in values.indexed) {
        final x = k * size.width / (values.length - 1);
        final y = size.height * 0.9 - (v - low) / (high == low ? 1 : high - low) * size.height * 0.8;
        k == 0 ? path.moveTo(x, y) : path.lineTo(x, y);
      }
      if (i == lines.length - 1) {
        final under = Path.from(path)
          ..lineTo(size.width, size.height)
          ..lineTo(0, size.height)
          ..close();
        canvas.drawPath(
          under,
          Paint()
            ..shader = LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [colour.withValues(alpha: 0.18), colour.withValues(alpha: 0)]).createShader(Offset.zero & size),
        );
      }
      canvas.drawPath(
        path,
        Paint()
          ..color = colour
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }
  }

  @override
  bool shouldRepaint(_Trend old) => true; // a few points, repainted only when a reading arrives
}
