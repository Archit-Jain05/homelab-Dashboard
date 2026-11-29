import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:homelab/homelab.dart';
import 'package:homelab/main.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

Map<String, dynamic> app(String id, String state, int mb, {bool protected = false}) =>
    {'id': id, 'name': id, 'state': state, 'running': state != 'stopped', 'memMb': mb, 'port': null, 'protected': protected};

Map<String, dynamic> snapshot() => {
      'totalMb': 3777, 'systemMb': 600, 'tempC': 40, 'diskUsedPct': 5, 'diskGb': 984, 'diskErrors': 0,
      'backup': {'at': 1795944258, 'ok': true, 'running': false},
      'apps': [app('n8n', 'running', 300), app('money', 'stopped', 0)],
      'sessions': [{'name': 'demo-app', 'running': false, 'starting': false, 'memMb': 0}],
      'alerts': [], 'trends': {'memory': [1, 2], 'temp': [1], 'disk': [1]},
    };

void main() {
  test('reads a snapshot and counts memory', () {
    final s = Snapshot.fromJson(snapshot());
    expect(s.freeMb, 3777 - 600 - 300);
    expect(s.status, 'money is stopped');
    expect(size(1727), '1.7 GB');
  });

  test('understands what people type as a server address', () {
    expect(serverUri('100.64.0.1').toString(), 'http://100.64.0.1');
    expect(serverUri(' homelab:8787/x ').toString(), 'http://homelab:8787');
    expect(serverUri('https://pi.example.test').toString(), 'https://pi.example.test');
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
  });
}
