import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:homelab/bento.dart';
import 'package:homelab/homelab.dart';
import 'package:homelab/lock.dart';
import 'package:homelab/terminal.dart';
import 'package:homelab/main.dart';
import 'package:homelab/notify.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:xterm/xterm.dart';

Map<String, dynamic> app(String id, String state, int mb, {bool protected = false}) =>
    {'id': id, 'name': id, 'state': state, 'running': state != 'stopped', 'memMb': mb, 'port': 5678, 'url': id == 'n8n' ? 'https://n8n.example.test' : null, 'protected': protected};

Map<String, dynamic> snapshot() => {
      'totalMb': 3777, 'systemMb': 600, 'tempC': 40, 'diskUsedPct': 5, 'diskGb': 984, 'diskErrors': 0,
      'backup': {'at': 1795944258, 'ok': true, 'running': false},
      'apps': [app('n8n', 'running', 300), app('money', 'stopped', 0)],
      'sessions': [{'name': 'demo-app', 'running': false, 'starting': false, 'memMb': 0}],
      'alerts': [], 'trends': {'memory': [1, 2], 'temp': [1], 'disk': [1]},
      'claudeHi': {'at': '08:00', 'lastAt': 1795944258, 'lastOk': true, 'lastText': '2/2', 'running': false},
    };

/// What a current helper sends (as web/dev/fake-helper.mjs): host, services, network, more trends and the portals.
Map<String, dynamic> full() => snapshot()
  ..['uptimeS'] = 45060
  ..['apps'] = [app('n8n', 'running', 300), {...app('immich', 'running', 760), 'port': 2283}, app('money', 'stopped', 0)]
  ..['host'] = {'name': 'homelab', 'kernel': '7.0.0-1024-raspi', 'os': 'Ubuntu 26.04 LTS', 'model': 'Raspberry Pi 4 Model B Rev 1.5', 'cpus': 4, 'load': [0.42, 0.55, 0.61]}
  ..['services'] = [{'name': 'cloudflared', 'active': true}, {'name': 'smbd', 'active': false}]
  ..['net'] = {'rxBps': 182000, 'txBps': 46000}
  ..['trends'] = {'memory': [1500, 1550], 'temp': [42, 41], 'disk': [5, 5], 'load': [0.3, 0.42], 'rx': [90000, 182000], 'tx': [20000, 46000]}
  ..['portals'] = [
    {'id': 'cloudflare', 'name': 'Cloudflare', 'url': 'https://dash.cloudflare.com', 'group': 'Network'},
    {'id': 'neon', 'name': 'Neon', 'url': 'https://console.neon.tech', 'group': 'Cloud'},
  ];

Api fakeApi(Map<String, dynamic> snap, [List<Object?>? actions]) => Api(serverUri('pi')!, token: 't', client: MockClient((r) async {
      if (r.url.path == '/api/action') actions?.add(jsonDecode(r.body));
      return http.Response(jsonEncode(r.url.path == '/api/snapshot' ? snap : {}), 200);
    }));

void main() {
  setUp(() {
    final binding = TestWidgetsFlutterBinding.ensureInitialized();
    FlutterSecureStorage.setMockInitialValues({});
    binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/widget'), (_) async => null);
  });

  test('reads a snapshot and counts memory', () {
    final s = Snapshot.fromJson(snapshot());
    expect(s.freeMb, 3777 - 600 - 300);
    expect(s.status, 'money is stopped');
    expect(s.claudeHi!.at, '08:00');
    expect(s.apps.first.url, 'https://n8n.example.test');
    expect(s.apps.last.url, isNull);
    expect(s.claudeHi!.lastText, '2/2');
    expect(size(1727), '1.7 GB');
    final now = DateTime.fromMillisecondsSinceEpoch(1800000000 * 1000);
    expect(ago(1800000000 - 30, now: now), 'just now');
    expect(ago(1800000000 - 720, now: now), '12 min ago');
    expect(ago(1800000000 - 9 * 3600, now: now), '9 h ago');
    expect(ago(1800000000 - 3 * 86400, now: now), '3 days ago');
    expect(ago(null), 'never');
  });

  test('understands what people type as a server address', () {
    expect(serverUri('100.64.0.1').toString(), 'http://100.64.0.1');
    expect(serverUri(' homelab:8787/x ').toString(), 'http://homelab:8787');
    expect(serverUri('https://pi.example.test').toString(), 'https://pi.example.test');
    expect(serverUri('homelab.example.com').toString(), 'https://homelab.example.com');
    expect(serverUri('homelab.tail1234.ts.net').toString(), 'http://homelab.tail1234.ts.net');
    expect(serverUri('100.64.0.1:8088').toString(), 'http://100.64.0.1:8088');
    expect(serverUri(''), isNull);
    expect(serverUri('ftp://x'), isNull);
  });

  test('sends the token, and a refused token means signed out', () async {
    final seen = <http.Request>[];
    final api = Api(serverUri('pi')!, token: 't0k', client: MockClient((r) async {
      seen.add(r);
      return http.Response('{"error":"Log in first"}', 401);
    }));
    await expectLater(api.snapshot(), throwsA(isA<LoggedOut>()));
    expect(seen.single.headers['authorization'], 'Bearer t0k');
  });

  test('sends the Cloudflare Access service token when there is one', () async {
    final seen = <http.Request>[];
    final api = Api(serverUri('https://dash.example.test')!, token: 't', access: const AccessToken('id1', 'sec1'), client: MockClient((r) async {
      seen.add(r);
      return http.Response(jsonEncode(snapshot()), 200);
    }));
    await api.snapshot();
    expect(seen.single.headers['cf-access-client-id'] ?? seen.single.headers['CF-Access-Client-Id'], 'id1');
    expect(seen.single.headers['cf-access-client-secret'] ?? seen.single.headers['CF-Access-Client-Secret'], 'sec1');
    final blocked = Api(serverUri('https://dash.example.test')!, token: 't', client: MockClient((r) async => http.Response('<!DOCTYPE html><title>Sign in</title>', 200)));
    await expectLater(blocked.snapshot(), throwsA(isA<ApiError>().having((e) => e.message, 'message', contains('Cloudflare Access'))));
  });

  test('asks whether a code is needed, and sends it with the password', () async {
    final seen = <http.Request>[];
    final api = Api(serverUri('pi')!, client: MockClient((r) async {
      seen.add(r);
      return http.Response(r.method == 'GET' ? '{"totp":true,"locked":true}' : '{"token":"t1"}', 200);
    }));
    expect(await api.needsCode(), isTrue);
    await api.login('a long password', '123456');
    expect(jsonDecode(seen.last.body), {'password': 'a long password', 'code': '123456'});
    expect(api.token, 't1');
    final open = Api(serverUri('pi')!, client: MockClient((r) async => http.Response('{"totp":true,"locked":false}', 200)));
    expect(await open.needsCode(), isFalse); // authenticator on but not locked: password only
  });

  test('no answer in time means the server is down', () async {
    final api = Api(serverUri('pi')!, token: 't', readTimeout: const Duration(milliseconds: 50), client: MockClient((r) async {
      await Future<void>.delayed(const Duration(seconds: 2));
      return http.Response('{}', 200);
    }));
    await expectLater(api.snapshot(), throwsA(isA<ServerDown>()));
    final refused = Api(serverUri('pi')!, token: 't', client: MockClient((r) async => throw http.ClientException('Connection refused')));
    await expectLater(refused.snapshot(), throwsA(isA<ServerDown>()));
  });

  testWidgets('shows Server down, and pulling down tries again', (tester) async {
    var up = false;
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async {
      if (!up) throw http.ClientException('Connection refused');
      return http.Response(jsonEncode(snapshot()), 200);
    }));
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: api, onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    expect(find.text('Server down'), findsOneWidget);
    up = true;
    await tester.fling(find.byType(ListView), const Offset(0, 400), 1200);
    await tester.pumpAndSettle();
    expect(find.text('Server down'), findsNothing);
    expect(find.byTooltip('Notifications, 1 unread'), findsOneWidget); // money is stopped: in the drawer, not a headline
  });

  testWidgets('the bell opens the notifications, and a notice can be marked read', (tester) async {
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: fakeApi(snapshot()), onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Notifications, 1 unread'));
    await tester.pumpAndSettle();
    expect(find.text('money is stopped'), findsOneWidget);
    await tester.tap(find.byTooltip('Mark as read'));
    await tester.pumpAndSettle();
    expect(find.text('All read'), findsOneWidget);
    expect(find.byTooltip('Mark as unread'), findsOneWidget);
    expect(find.byTooltip('Notifications, none unread'), findsOneWidget);
  });

  testWidgets('the account button opens account and server settings', (tester) async {
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: fakeApi(full()), onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Account and server'));
    await tester.pumpAndSettle();
    for (final t in ['Change password', 'Sign out', 'Notifications']) {
      expect(find.descendant(of: find.byType(Drawer), matching: find.text(t)), findsOneWidget, reason: t);
    }
    await tester.scrollUntilVisible(find.text('Raspberry Pi 4 Model B Rev 1.5'), 200, scrollable: find.descendant(of: find.byType(Drawer), matching: find.byType(Scrollable)).first);
    expect(find.text('Raspberry Pi 4 Model B Rev 1.5'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Reboot the Pi'), 200, scrollable: find.descendant(of: find.byType(Drawer), matching: find.byType(Scrollable)).first);
    expect(find.text('Reboot the Pi'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Check for updates'), 200, scrollable: find.descendant(of: find.byType(Drawer), matching: find.byType(Scrollable)).first);
    expect(find.text('Check for updates'), findsOneWidget); // the manual update check, always shown (it says why when it can't install)
  });

  testWidgets('the switches per kind of notification are in Account, not on the alerts screen, and say when the server has no push', (tester) async {
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/push'), (_) async => {'possible': false, 'decided': false, 'on': false});
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/push'), null));
    final posts = <Object?>[];
    var on = true;
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async {
      if (r.url.path == '/api/notify') {
        if (r.method == 'POST') {
          posts.add(jsonDecode(r.body));
          on = false;
          return http.Response('{}', 200);
        }
        return http.Response(jsonEncode({'types': [{'id': 'backup', 'name': 'Backups', 'about': 'Each night', 'on': on}], 'push': {'ready': false, 'topic': '', 'key': 'k'}}), 200);
      }
      return http.Response(jsonEncode(r.url.path == '/api/snapshot' ? {...snapshot(), 'alerts': [{'text': 'Disk errors', 'at': 1800000000, 'attention': true, 'detail': '2 since the last start'}]} : {}), 200);
    }));
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: api, onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alerts').last);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('2 since the last start'), 200, scrollable: find.byType(Scrollable).last);
    expect(find.text('Disk errors'), findsWidgets);
    expect(find.text('Send a test'), findsNothing); // the list alone: nothing loads in above it and pushes it down
    await tester.tap(find.byTooltip('Account and server'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Send a test'), 200, scrollable: find.descendant(of: find.byType(Drawer), matching: find.byType(Scrollable)).first);
    expect(find.textContaining('outside watcher is not set up'), findsOneWidget);
    expect(tester.widget<OutlinedButton>(find.widgetWithText(OutlinedButton, 'Send a test')).onPressed, isNull);
    final row = find.widgetWithText(SwitchListTile, 'Backups');
    await tester.ensureVisible(row);
    await tester.pumpAndSettle();
    expect(tester.widget<SwitchListTile>(row).value, isTrue);
    await tester.tap(row);
    await tester.pumpAndSettle();
    expect(posts, [{'set': 'backup=off'}]);
    expect(tester.widget<SwitchListTile>(row).value, isFalse);
  });

  testWidgets('Clear empties Alerts on the Pi, and History still lists them with their date and time', (tester) async {
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/push'), (_) async => {'possible': false, 'decided': false, 'on': false});
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/push'), null));
    final now = DateTime.now().millisecondsSinceEpoch ~/ 1000;
    final disk = {'text': 'Disk errors', 'at': now - 7200, 'attention': true, 'detail': '2 since the last start'};
    final posts = <Object?>[];
    var cleared = 0;
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async {
      if (r.url.path == '/api/alerts') {
        if (r.method == 'POST') {
          posts.add(jsonDecode(r.body));
          cleared = now;
          return http.Response('{}', 200);
        }
        return http.Response(jsonEncode({'alerts': [disk], 'cleared': cleared}), 200);
      }
      return http.Response(jsonEncode(r.url.path == '/api/snapshot' ? {...snapshot(), 'alerts': cleared > 0 ? [] : [disk], 'alertsCleared': cleared} : {}), 200);
    }));
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: api, onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alerts').last);
    await tester.pumpAndSettle();
    expect(find.text('Disk errors'), findsWidgets);
    await tester.tap(find.text('Clear'));
    await tester.pumpAndSettle();
    expect(posts, [{'clear': true}]);
    expect(find.text('Clear'), findsNothing); // nothing left to clear
    expect(find.textContaining('Nothing new since you cleared them just now.'), findsWidgets);
    await tester.tap(find.text('History'));
    await tester.pumpAndSettle();
    expect(find.text('Alert history'), findsOneWidget);
    expect(find.text('Disk errors'), findsOneWidget);
    expect(find.text(when(now - 7200)), findsOneWidget);
  });

  testWidgets('a phone joins the channel once after signing in, unless it was turned off here', (tester) async {
    final calls = <String>[];
    var decided = false;
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/push'), (c) async {
      calls.add(c.method);
      return c.method == 'state' ? {'possible': true, 'decided': decided, 'on': false} : true;
    });
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/push'), null));
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async =>
        http.Response(jsonEncode(r.url.path == '/api/notify' ? {'types': [], 'push': {'ready': true, 'topic': 'h1', 'key': 'k'}} : snapshot()), 200)));
    await autoPush(api);
    expect(calls, ['state', 'enable']);
    calls.clear();
    decided = true;
    await autoPush(api);
    expect(calls, ['state']);
  });

  testWidgets('shutting down warns first, and only a confirmed one is sent', (tester) async {
    final actions = <Object?>[];
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async {
      if (r.url.path == '/api/action') actions.add(jsonDecode(r.body));
      return http.Response(jsonEncode(r.url.path == '/api/snapshot' ? snapshot() : {}), 200);
    }));
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: api, onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Account and server'));
    await tester.pumpAndSettle();
    final button = find.widgetWithText(OutlinedButton, 'Shut down');
    await tester.scrollUntilVisible(button, 200, scrollable: find.descendant(of: find.byType(Drawer), matching: find.byType(Scrollable)).first);
    await tester.ensureVisible(button);
    await tester.pumpAndSettle();
    await tester.tap(button);
    await tester.pumpAndSettle();
    expect(find.text('Shut down the Pi?'), findsOneWidget);
    expect(find.textContaining('unplug its power'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(actions, isEmpty);
    await tester.tap(button);
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Shut down'));
    await tester.pumpAndSettle();
    expect((actions.single as Map)['action'], 'pi.shutdown');
  });

  testWidgets('fullscreen hides the header, the navigation and the system bars, and back leaves it', (tester) async {
    final modes = <Object?>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (c) async {
      if (c.method.startsWith('SystemChrome.setEnabledSystemUI')) modes.add(c.method.endsWith('Mode') ? c.arguments : 'bars');
      return null;
    });
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: fakeApi(snapshot()), onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Fullscreen'));
    await tester.pumpAndSettle();
    expect(modes.last, 'SystemUiMode.immersiveSticky');
    expect(find.byTooltip('Account and server'), findsNothing);
    await tester.tap(find.text('Apps').first); // the sidebar switches screens
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Hide the sidebar'));
    await tester.pumpAndSettle();
    expect(find.text('Sessions'), findsNothing);
    await tester.tap(find.byTooltip('Show the sidebar'));
    await tester.pumpAndSettle();
    expect(find.text('Sessions'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(modes.last, 'bars');
    expect(find.byTooltip('Account and server'), findsOneWidget);
    expect(find.byTooltip('Leave fullscreen'), findsNothing);
  });

  testWidgets('the terminal: the password once, then the fingerprint, and the password again when the Pi forgot it', (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    final posts = <String>[];
    final device = <String>[];
    var known = true, enrolled = true;
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/key'), (c) async {
      device.add(c.method);
      return switch (c.method) { 'able' => enrolled, 'make' => 'SPKI', 'sign' => 'signed ${c.arguments}', _ => null };
    });
    final ask = askOwner;
    askOwner = () async => null;
    addTearDown(() {
      askOwner = ask;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/key'), null);
    });
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async {
      final path = r.url.path.replaceFirst('/api/shell/', '');
      if (path case 'unlock' || 'key') posts.add('$path ${r.body}');
      return switch (path) {
        'challenge' => http.Response('{"challenge":"c1"}', 200),
        'key' => http.Response('{"id":"k1"}', 200),
        'unlock' => r.body.contains('signature') && !known ? http.Response('{"error":"not accepted"}', 403) : http.Response('{"token":"${'u' * 40}"}', 200),
        _ => http.Response('{"error":"The shell has ended","tabs":[]}', path == 'term' && r.method == 'GET' ? 200 : 410),
      };
    }));
    final s = ShellSession(api);
    await tester.runAsync(() => s.open('pw', remember: true));
    expect(s.fingerprint, isTrue);
    expect(posts, ['unlock {"password":"pw"}', 'key {"kind":"android","spki":"SPKI"}']);

    final later = ShellSession(api); // the app was closed and opened again
    await tester.runAsync(later.lookForKey);
    await tester.runAsync(later.openWithFingerprint);
    expect(later.locked, isFalse);
    expect(posts.last, 'unlock {"key":"k1","challenge":"c1","signature":"signed c1"}');

    enrolled = false; // no reader, or no finger enrolled: never mentioned, even if it was used before
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: TerminalPane(session: ShellSession(api)))));
    await tester.pumpAndSettle();
    expect(find.text('Unlock'), findsOneWidget);
    expect(find.textContaining('fingerprint'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    enrolled = true;

    known = false; // a new dashboard password ended every key
    final after = ShellSession(api);
    await tester.runAsync(after.lookForKey);
    await tester.runAsync(after.openWithFingerprint);
    expect((after.locked, after.fingerprint, device.last), (true, false, 'drop'));
  });

  testWidgets('the fan shows what it does, and can be set', (tester) async {
    final actions = <Object?>[];
    var mode = 'auto';
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async {
      if (r.url.path == '/api/action') {
        actions.add(jsonDecode(r.body));
        mode = 'on';
      }
      return http.Response.bytes(utf8.encode(jsonEncode(r.url.path == '/api/snapshot' ? {...snapshot(), 'fan': {'on': mode == 'on', 'mode': mode, 'high': 65, 'low': 40}} : {})), 200);
    }));
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: api, onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('On at 65 °C, off at 40 °C'), 200, scrollable: find.byType(Scrollable).first);
    final button = find.descendant(of: find.byType(SegmentedButton<String>), matching: find.text('On'));
    await tester.ensureVisible(button);
    await tester.pumpAndSettle();
    await tester.tap(button);
    await tester.pumpAndSettle();
    expect(actions, [{'action': 'fan.set', 'target': 'on'}]);
    expect(find.text('Kept on until you change it'), findsOneWidget);
  });

  testWidgets('the terminal on screen: its real size, one resize for the keyboard, the wheel, Ctrl and Paste', (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (c) async => c.method == 'Clipboard.getData' ? {'text': 'pasted'} : null);
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/key'), (c) async => c.method == 'able' ? false : null);
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('homelab/key'), null));
    final sizes = <String>[];
    final typed = <String>[];
    var outputs = 0;
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async {
      final path = r.url.path.replaceFirst('/api/shell/', '');
      if (path == 'term' && r.method == 'POST' || path.endsWith('/size')) sizes.add('${path.split('/').last} ${jsonDecode(r.body)['cols']}x${jsonDecode(r.body)['rows']}');
      if (path.endsWith('/input')) typed.add(utf8.decode(r.bodyBytes));
      if (path.endsWith('/output')) {
        if (outputs++ > 0) await Future<void>.delayed(const Duration(minutes: 1));
        return http.Response.bytes(utf8.encode('\x1b[?1049h\x1b[?1002h\x1b[?1006h'), 200); // what tmux sends: its own screen, and the mouse
      }
      return http.Response(switch (path) { 'unlock' => '{"token":"${'u' * 40}"}', 'term' => '{"id":"v1","tabs":[{"name":"1"}]}', _ => '{}' }, 200);
    }));
    final s = ShellSession(api);
    Widget at(double height) => MaterialApp(home: Scaffold(body: SizedBox(height: height, child: TerminalPane(session: s))));
    await tester.pumpWidget(at(560));
    unawaited(s.open('pw')); // it waits for the first frame with the terminal in it
    for (var i = 0; i < 12; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    final first = sizes.single;
    expect(first, startsWith('term '));
    expect(first, isNot('term 80x24'));

    for (final h in [500.0, 440.0, 380.0, 340.0]) { // the keyboard slides in
      await tester.pumpWidget(at(h));
      await tester.pump(const Duration(milliseconds: 40));
    }
    await tester.pump(const Duration(seconds: 1));
    await tester.pump(const Duration(seconds: 1));
    expect(sizes, hasLength(2));
    expect(sizes.last, startsWith('size '));

    typed.clear();
    final lines = List.filled(6, TerminalMouseButton.wheelUp) + List.filled(3, TerminalMouseButton.wheelDown);
    for (final b in lines) {
      s.terminal.mouseInput(b, TerminalMouseButtonState.down, const CellOffset(0, 0));
    }
    await tester.pump(const Duration(milliseconds: 50));
    expect(RegExp(r'\[<(\d+);').allMatches(typed.join()).map((m) => m[1]), ['64', '64', '65']); // every third line, and never 68 or 69

    typed.clear();
    await tester.tap(find.text('Ctrl'));
    s.terminal.textInput('c');
    s.terminal.textInput('c');
    await tester.pump(const Duration(milliseconds: 50));
    expect(typed.join(), '\x03c');

    typed.clear();
    await tester.dragUntilVisible(find.text('Paste'), find.byType(ListView).last, const Offset(-80, 0));
    await tester.tap(find.text('Paste'));
    await tester.pump(const Duration(milliseconds: 50));
    expect(typed.join(), contains('pasted'));
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(minutes: 2));
  });

  testWidgets('a token that ran out asks for the password again, but is not signing out', (tester) async {
    final calls = <String>[];
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async => http.Response('{"error":"Log in first"}', 401)));
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: api, onSignOut: () => calls.add('out'), onExpired: () => calls.add('expired'), every: const Duration(hours: 1))));
    await tester.pump(); // not settle: the spinner turns until the sign-in screen replaces it
    await tester.pump(const Duration(milliseconds: 100));
    await tester.pumpWidget(const SizedBox());
    expect(calls, ['expired']);
  });

  testWidgets('starting a session sends the action', (tester) async {
    final actions = <Object?>[];
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async {
      if (r.url.path == '/api/action') actions.add(jsonDecode(r.body));
      return http.Response(jsonEncode(r.url.path == '/api/snapshot' ? snapshot() : {}), 200);
    }));
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: api, onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Sessions'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Start'));
    await tester.pumpAndSettle();
    expect(actions, [{'action': 'session.start', 'target': 'demo-app'}]);
    await tester.scrollUntilVisible(find.text('Send hi now'), 200, scrollable: find.byType(Scrollable).last); // the rail scrolls too
    await tester.tap(find.text('Send hi now'));
    await tester.pumpAndSettle();
    expect(actions.last, {'action': 'claude.hi'});
  });

  Map<String, dynamic> withAccounts() => snapshot()
    ..['claudeHi'] = {
      'at': '08:00',
      'accounts': [
        {'number': 1, 'label': 'one@example.test', 'at': '08:00', 'lastAt': 1795944258, 'lastOk': true},
        {'number': 2, 'label': 'two@example.test', 'at': '09:30', 'lastAt': null, 'lastOk': null},
      ],
      'lastAt': 1795944258,
      'lastOk': true,
      'lastText': '2/2',
      'running': false,
    };

  test('each Claude account has its own time, and the times read in a few words', () {
    final hi = Snapshot.fromJson(withAccounts()).claudeHi!;
    expect([for (final a in hi.accounts) (a.number, a.at)], [(1, '08:00'), (2, '09:30')]);
    expect(hi.daily, '08:00 and 09:30');
    expect(Snapshot.fromJson(snapshot()).claudeHi!.accounts, isEmpty); // a helper from before per-account times
    expect(Snapshot.fromJson(snapshot()).claudeHi!.daily, '08:00'); // and its single time still reads
  });

  testWidgets('the hi sender shows every account with its time, and turns one off by itself', (tester) async {
    final actions = <Object?>[];
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: fakeApi(withAccounts(), actions), onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Sessions'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Account 2'), 200, scrollable: find.byType(Scrollable).last);
    expect(find.text('Every day at 08:00'), findsOneWidget);
    expect(find.text('Every day at 09:30'), findsOneWidget);
    final off = find.text('Turn off').last; // the second account's
    await tester.ensureVisible(off);
    await tester.pumpAndSettle();
    await tester.tap(off);
    await tester.pumpAndSettle();
    expect(actions.last, {'action': 'claude.schedule', 'target': '2=off'});
  });

  test('reads host, services, network, trends and portals, and does without them', () {
    final s = Snapshot.fromJson(full());
    expect(s.host!.cpuPct, 11); // 0.42 over 4 cores
    expect(s.host!.model, 'Raspberry Pi 4 Model B Rev 1.5');
    expect([for (final v in s.services) '${v.label} ${v.active}'], ['Cloudflare tunnel true', 'File sharing false']);
    expect(s.net!.rx, 182000);
    expect(rate(s.net!.rx), '182 kB/s');
    expect(rate(1400000), '1.4 MB/s');
    expect(s.loadTrend, [0.3, 0.42]);
    expect(s.txTrend.last, 46000);
    expect(s.portals.map((p) => p.group), ['Network', 'Cloud']);
    expect(s.diskGb, 984);
    expect(span(s.uptimeS!), '12 h 31 min');
    expect(span(3 * 86400 + 4 * 3600), '3 days 4 h');
    // an older helper leaves all of it out
    final old = Snapshot.fromJson(snapshot()..remove('diskGb'));
    expect(old.host, isNull);
    expect(old.net, isNull);
    expect(old.uptimeS, isNull);
    expect(old.diskGb, isNull);
    expect(old.services, isEmpty);
    expect(old.portals, isEmpty);
    expect(old.loadTrend, isEmpty);
  });

  test('an app opens at its public address, else at its port on the Pi', () {
    final apps = Snapshot.fromJson(full()).apps;
    final pi = serverUri('homelab.tail1234.ts.net')!;
    expect(apps[0].link(pi).toString(), 'https://n8n.example.test');
    expect(apps[1].link(pi).toString(), 'http://homelab.tail1234.ts.net:2283/');
    expect(App.fromJson({...app('tailscale', 'running', 40), 'port': null}).link(pi), isNull);
  });

  testWidgets('tapping an app tile opens it; holding a stopped one offers Start', (tester) async {
    tester.view.physicalSize = const Size(412, 915);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final opened = <Uri>[];
    openLink = (u) async {
      opened.add(u);
      return true;
    };
    final actions = <Object?>[];
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: fakeApi(full(), actions), onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Running · 300 MB'));
    await tester.tap(find.text('Running · 760 MB'));
    expect(opened.map((u) => '$u'), ['https://n8n.example.test', 'http://pi:2283/']);
    await tester.tap(find.text('Stopped').first); // money: nothing to open, so its actions come up
    await tester.pumpAndSettle();
    final sheet = find.byType(BottomSheet);
    expect(find.descendant(of: sheet, matching: find.text('Open')), findsNothing);
    expect(find.descendant(of: sheet, matching: find.text('Logs')), findsOneWidget);
    await tester.tap(find.descendant(of: sheet, matching: find.text('Start')));
    await tester.pumpAndSettle();
    expect(actions, [{'action': 'app.start', 'target': 'money'}]);
  });

  testWidgets('upright keeps the floating tab bar; on its side or on a tablet the navigation is a rail', (tester) async {
    addTearDown(tester.view.reset);
    for (final (size, rail) in const [(Size(412, 915), false), (Size(915, 412), true), (Size(1280, 800), true)]) {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      await tester.pumpWidget(HomelabApp(home: Dashboard(key: ValueKey(size), api: fakeApi(full()), onSignOut: () {}, every: const Duration(hours: 1))));
      await tester.pumpAndSettle();
      expect(find.byType(NavigationRail), rail ? findsOneWidget : findsNothing, reason: '$size');
      expect(find.text('Overview'), findsOneWidget, reason: '$size');
      expect(find.byTooltip('Notifications, 1 unread'), findsOneWidget, reason: '$size');
      expect(find.byTooltip('Account and server'), findsOneWidget, reason: '$size');
      expect(tester.getBottomLeft(find.text('Alerts')).dy, lessThan(size.height), reason: 'every tab fits at $size');
    }
  });

  testWidgets('every container and every open Claude session on the Pi is listed', (tester) async {
    tester.view.physicalSize = const Size(412, 2400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final snap = full()
      ..['apps'] = [
        {...app('immich', 'unhealthy', 450), 'containers': [{'name': 'immich-redis', 'state': 'running', 'memMb': 12}, {'name': 'immich-server', 'state': 'unhealthy', 'memMb': 438}]},
        {...app('brave_montalcini', 'stopped', 0), 'containers': [{'name': 'brave_montalcini', 'state': 'stopped', 'memMb': 0}]},
      ]
      ..['sessions'] = [{'name': 'Kira', 'running': true, 'starting': false, 'memMb': 150}, {'name': 'Shop', 'running': false, 'starting': false, 'memMb': 0}]
      ..['liveSessions'] = [
        {'id': '1', 'name': 'Homelab scripts', 'where': '~', 'project': null, 'busy': true, 'startedAt': 1795944258, 'memMb': 200, 'managed': false},
        {'id': '2', 'name': 'Fix the card', 'where': 'Kira', 'project': 'Kira', 'busy': false, 'startedAt': 1795944258, 'memMb': 90, 'managed': true},
      ]
      ..['pastSessions'] = [for (var i = 0; i < 10; i++) {'id': 'p$i', 'name': 'Projecto $i', 'where': 'x', 'lastAt': 1795944258, 'gone': i == 1}];
    final d = Snapshot.fromJson(snap);
    expect((d.claudeCount, d.claudeMb), (2, 350)); // Kira's server already counts the memory of the session inside it
    await tester.pumpWidget(HomelabApp(home: Dashboard(api: fakeApi(snap), onSignOut: () {}, every: const Duration(hours: 1))));
    await tester.pumpAndSettle();
    expect(find.text('Homelab scripts'), findsOneWidget);
    expect(find.text('Shop'), findsNothing); // off: only on the Sessions tab
    await tester.tap(find.text('Apps').last);
    await tester.pumpAndSettle();
    expect(find.text('immich-redis'), findsOneWidget);
    expect(find.text('immich-server'), findsOneWidget);
    expect(find.text('brave_montalcini'), findsOneWidget); // a container of its own is one app, not listed twice
    await tester.tap(find.text('Sessions').last);
    await tester.pumpAndSettle();
    for (final t in ['Open now', 'Homelab scripts', 'Fix the card', 'Projects', 'Kira', 'Shop', 'Stopped', 'Projecto 0', 'x, folder deleted']) {
      expect(find.text(t), findsOneWidget, reason: t);
    }
    expect(find.text('Projecto 9'), findsNothing);
    await tester.tap(find.text('Show all 10'));
    await tester.pumpAndSettle();
    expect(find.text('Projecto 9'), findsOneWidget);
  });

  test('app tiles fill their rows', () {
    expect([for (final n in [1, 5, 6, 7, 13]) perRow(n, 6)], [1, 5, 6, 4, 5]);
    expect(perRow(7, 2), 2);
  });

  test('notices: problems now first, then alerts; read marks go when the problem does', () {
    final d = Snapshot.fromJson(snapshot()
      ..['apps'] = [app('n8n', 'running', 300), app('mm', 'stopped', 0)]
      ..['services'] = [{'name': 'cloudflared', 'active': false}, {'name': 'smbd', 'active': false}]
      ..['alerts'] = [{'text': 'Disk trend', 'at': 900, 'attention': true}]);
    final list = notices(d);
    expect([for (final n in list) n.text], ['mm is stopped', 'The Cloudflare tunnel is down', 'Disk trend']);
    expect(list.first.start, 'mm');
    expect(list.last.tone, 'warn');
    final read = [for (final n in list) n.id];
    expect(unread(list, read), 0);
    final fixed = notices(Snapshot.fromJson(snapshot()..['apps'] = [app('n8n', 'running', 300), app('mm', 'running', 100)]));
    expect(keepRead(read, fixed), isNot(contains('app:mm:stopped')));
  });

  test('a wrong current password is an error, not a sign-out', () async {
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async => http.Response('{"error":"Wrong current password"}', 403)));
    await expectLater(api.changePassword('nope', '', 'a long new password'), throwsA(isA<ApiError>().having((e) => e.message, 'message', 'Wrong current password')));
  });

  group('fingerprint lock', () {
    final real = askOwner;
    tearDown(() {
      askOwner = real;
      lockOn.value = false;
    });
    Future<void> away(WidgetTester t) async {
      for (final s in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused, AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
        t.binding.handleAppLifecycleStateChanged(s);
      }
      await t.pumpAndSettle();
    }

    testWidgets('covers the app until the owner unlocks it, and again after a minute away', (tester) async {
      FlutterSecureStorage.setMockInitialValues({'lock': '1'});
      String? answer = '';
      askOwner = () async => answer;
      var clock = DateTime(2026);
      var taps = 0;
      await tester.pumpWidget(MaterialApp(
        builder: (_, child) => LockGate(now: () => clock, child: child!),
        home: Scaffold(body: Center(child: TextButton(onPressed: () => taps++, child: const Text('Reboot')))),
      ));
      await tester.pumpAndSettle();
      expect(find.text('homelab is locked'), findsOneWidget); // cancelled: stays locked
      await tester.tapAt(const Offset(5, 5));
      await tester.tap(find.text('Reboot'), warnIfMissed: false);
      expect(taps, 0); // nothing underneath can be pressed
      answer = null;
      await tester.tap(find.text('Unlock'));
      await tester.pumpAndSettle();
      expect(find.text('homelab is locked'), findsNothing);
      await tester.tap(find.text('Reboot'));
      expect(taps, 1);

      answer = '';
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await away(tester); // back at once: still open
      expect(find.text('homelab is locked'), findsNothing);
      for (final st in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]) {
        tester.binding.handleAppLifecycleStateChanged(st);
      }
      clock = clock.add(const Duration(minutes: 1));
      for (final st in [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
        tester.binding.handleAppLifecycleStateChanged(st);
      }
      await tester.pumpAndSettle();
      expect(find.text('homelab is locked'), findsOneWidget);
    });

    testWidgets('signing out from the lock screen removes the lock', (tester) async {
      FlutterSecureStorage.setMockInitialValues({'lock': '1', 'server': 'pi', 'token': 't'});
      askOwner = () async => '';
      await tester.pumpWidget(const HomelabApp());
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.text('homelab is locked'), findsOneWidget);
      await tester.tap(find.text('Sign out and use my password'));
      await tester.pumpAndSettle();
      expect(find.text('homelab is locked'), findsNothing);
      expect(find.byType(SignIn), findsOneWidget);
      expect(await const FlutterSecureStorage().read(key: 'token'), isNull);
    });

    test('turning it on or off needs the owner', () async {
      askOwner = () async => '';
      expect(await setLock(true), '');
      expect(lockOn.value, isFalse);
      askOwner = () async => null;
      expect(await setLock(true), isNull);
      expect(lockOn.value, isTrue);
      askOwner = () async => '';
      await setLock(false);
      expect(lockOn.value, isTrue);
    });
  });

  test('the terminal: the password, a new tab, its output, keys, and the tab outliving the view', () async {
    final seen = <String>[];
    final typed = <String>[];
    var tabs = <Map<String, Object>>[];
    var outputs = 0;
    final api = Api(serverUri('pi')!, token: 't', client: MockClient((r) async {
      final path = r.url.path.replaceFirst('/api/shell/', '');
      seen.add('${r.method} $path ${r.headers['x-homelab-unlock'] == 'u' * 40 ? 'unlocked' : '-'}');
      http.Response json(Object o, [int status = 200]) => http.Response(jsonEncode(o), status);
      switch ('${r.method} $path') {
        case 'POST unlock':
          return jsonDecode(r.body)['password'] == 'pw' ? json({'token': 'u' * 40}) : json({'error': 'Wrong password'}, 403);
        case 'GET term':
          return json({'tabs': tabs});
        case 'POST term/tab':
          tabs = [{'name': '1', 'command': 'bash', 'where': '~', 'attached': false}];
          return json({'tab': '1'});
        case 'POST term':
          return json({'id': 'v1', 'tab': jsonDecode(r.body)['tab']});
        case 'GET term/v1/output':
          if (++outputs > 1) await Future<void>.delayed(const Duration(milliseconds: 400)); // the shell exits a little later
          return outputs == 1 ? http.Response.bytes(utf8.encode('hello from the Pi \u2713\r\n'), 200) : json({'error': 'The shell has ended'}, 410);
        case 'POST term/v1/input':
          typed.add(utf8.decode(r.bodyBytes));
          return json({});
      }
      return json({});
    }));
    final s = ShellSession(api);
    expect(s.locked, isTrue);
    await s.open('nope');
    expect((s.locked, s.problem), (true, 'Wrong password'));
    await s.open('pw');
    await Future<void>.delayed(const Duration(milliseconds: 150));
    expect(s.locked, isFalse);
    expect(s.shown, '1');
    expect(s.tabs.single.label, '1 · ~');
    expect(s.terminal.buffer.lines[0].toString(), contains('hello from the Pi \u2713'));
    s.send('ls\r');
    s.scroll(up: true);
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(typed.join(), startsWith('ls\r\x1b[<64;'));
    expect(s.ended, isFalse);
    await Future<void>.delayed(const Duration(milliseconds: 500));
    expect(s.ended, isTrue); // the second read said the shell ended
    expect(seen.where((l) => l.startsWith('POST term ') || l.startsWith('GET term/v1')).every((l) => l.endsWith('unlocked')), isTrue);
    s.pause(); // leaving the screen only stops watching: no tab is closed
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect(seen.where((l) => l.startsWith('DELETE term/tab')), isEmpty);
  });
}
