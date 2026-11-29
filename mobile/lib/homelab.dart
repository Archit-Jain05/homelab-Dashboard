// Data from /api/snapshot and the calls to the dashboard server. Mirrors web/lib/homelab.ts: change both together.
import 'dart:convert';

import 'package:http/http.dart' as http;

class App {
  App.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        name = j['name'],
        state = j['state'],
        running = j['running'],
        memMb = j['memMb'],
        port = j['port'],
        protected = j['protected'];
  final String id, name, state;
  final bool running, protected;
  final int memMb;
  final int? port;
}

class Session {
  Session.fromJson(Map<String, dynamic> j)
      : name = j['name'],
        running = j['running'],
        starting = j['starting'],
        memMb = j['memMb'];
  final String name;
  final bool running, starting;
  final int memMb;
}

class Snapshot {
  Snapshot.fromJson(Map<String, dynamic> j)
      : totalMb = j['totalMb'],
        systemMb = j['systemMb'],
        tempC = j['tempC'],
        diskUsedPct = j['diskUsedPct'],
        diskErrors = j['diskErrors'],
        backupAt = j['backup']['at'],
        backupOk = j['backup']['ok'],
        backupRunning = j['backup']['running'],
        apps = [for (final a in j['apps']) App.fromJson(a)],
        sessions = [for (final s in j['sessions']) Session.fromJson(s)],
        alerts = [for (final a in j['alerts']) (text: a['text'] as String, at: a['at'] as int, attention: a['attention'] as bool)],
        memoryTrend = [for (final v in j['trends']['memory']) (v as num).toDouble()];

  final int totalMb, systemMb, tempC, diskUsedPct, diskErrors;
  final int? backupAt;
  final bool backupOk, backupRunning;
  final List<App> apps;
  final List<Session> sessions;
  final List<({String text, int at, bool attention})> alerts;
  final List<double> memoryTrend;

  int get freeMb {
    final used = systemMb +
        apps.where((a) => a.running).fold<int>(0, (sum, a) => sum + a.memMb) +
        sessions.where((s) => s.running).fold<int>(0, (sum, s) => sum + s.memMb);
    return used >= totalMb ? 0 : totalMb - used;
  }

  bool get lowMemory => freeMb < 900;
  String get status {
    final wrong = [for (final a in apps) if (a.state != 'running') '${a.name} is ${a.state}'];
    return wrong.isEmpty ? 'All apps are running' : wrong.join(', ');
  }
}

String size(int mb) => mb >= 1000 ? '${(mb / 1024).toStringAsFixed(1)} GB' : '$mb MB';

String when(int? unix) {
  if (unix == null) return 'never';
  final t = DateTime.fromMillisecondsSinceEpoch(unix * 1000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  String two(int n) => n.toString().padLeft(2, '0');
  return '${t.day} ${months[t.month - 1]}, ${two(t.hour)}:${two(t.minute)}';
}

/// What the user typed -> the server's address. Accepts "100.x.y.z", "homelab:8080" or a full http(s) URL.
Uri? serverUri(String typed) {
  var text = typed.trim();
  if (text.isEmpty) return null;
  if (!text.contains('://')) text = 'http://$text';
  final uri = Uri.tryParse(text);
  if (uri == null || uri.host.isEmpty || !['http', 'https'].contains(uri.scheme)) return null;
  return Uri(scheme: uri.scheme, host: uri.host, port: uri.hasPort ? uri.port : null);
}

class LoggedOut implements Exception {}

class ApiError implements Exception {
  ApiError(this.message);
  final String message;
  @override
  String toString() => message;
}

class Api {
  Api(this.server, {this.token, http.Client? client}) : client = client ?? http.Client();
  final Uri server;
  String? token;
  final http.Client client;

  Future<Map<String, dynamic>> _call(String path, {Object? body, Duration timeout = const Duration(seconds: 45)}) async {
    final url = server.replace(path: path);
    final headers = {'content-type': 'application/json', if (token != null) 'authorization': 'Bearer $token'};
    final http.Response res;
    try {
      res = await (body == null ? client.get(url, headers: headers) : client.post(url, headers: headers, body: jsonEncode(body))).timeout(timeout);
    } catch (_) {
      throw ApiError('Cannot reach the dashboard. Is Tailscale on?');
    }
    Map<String, dynamic> data;
    try {
      data = jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {
      throw ApiError('Unexpected answer (${res.statusCode})');
    }
    if (res.statusCode == 401 && token != null) throw LoggedOut();
    if (res.statusCode >= 400) throw ApiError(data['error'] ?? 'Error ${res.statusCode}');
    return data;
  }

  Future<void> login(String password) async => token = (await _call('/api/login', body: {'password': password}))['token'];
  Future<Snapshot> snapshot() async => Snapshot.fromJson(await _call('/api/snapshot'));
  Future<Map<String, dynamic>> action(String action, [String? target]) =>
      _call('/api/action', body: {'action': action, 'target': ?target}, timeout: const Duration(minutes: 6));
}
