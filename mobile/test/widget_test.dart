import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:homelab/homelab.dart';
import 'package:homelab/main.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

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

void main() {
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
      return http.Response(r.method == 'GET' ? '{"totp":true}' : '{"token":"t1"}', 200);
    }));
    expect(await api.needsCode(), isTrue);
    await api.login('a long password', '123456');
    expect(jsonDecode(seen.last.body), {'password': 'a long password', 'code': '123456'});
    expect(api.token, 't1');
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
    expect(find.text('money is stopped'), findsOneWidget);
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
    await tester.scrollUntilVisible(find.text('Send hi now'), 200);
    await tester.tap(find.text('Send hi now'));
    await tester.pumpAndSettle();
    expect(actions.last, {'action': 'claude.hi'});
  });
}
