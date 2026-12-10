// Data from /api/snapshot and the calls to the dashboard server. Mirrors web/lib/homelab.ts: change both together.
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';

class App {
  App.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        name = j['name'],
        state = j['state'],
        running = j['running'],
        memMb = j['memMb'],
        port = j['port'],
        url = j['url'],
        protected = j['protected'];
  final String id, name, state;
  final bool running, protected;
  final int memMb;
  final int? port;
  final String? url; // its public address (the Pi's proxy), if any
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

/// The Claude "hi" sender (mirrors ClaudeHi in web/lib/homelab.ts): the daily time or null, the last run, running now.
class ClaudeHi {
  ClaudeHi.fromJson(Map<String, dynamic> j)
      : at = j['at'],
        lastAt = j['lastAt'],
        lastOk = j['lastOk'],
        lastText = j['lastText'] ?? '',
        running = j['running'] ?? false;
  final String? at;
  final int? lastAt;
  final bool? lastOk;
  final String lastText; // "said/accounts", e.g. "2/2"
  final bool running;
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
        memoryTrend = [for (final v in j['trends']['memory']) (v as num).toDouble()],
        claudeHi = j['claudeHi'] == null ? null : ClaudeHi.fromJson(j['claudeHi']);

  final int totalMb, systemMb, tempC, diskUsedPct, diskErrors;
  final int? backupAt;
  final bool backupOk, backupRunning;
  final List<App> apps;
  final List<Session> sessions;
  final List<({String text, int at, bool attention})> alerts;
  final List<double> memoryTrend;
  final ClaudeHi? claudeHi; // older helpers leave it out

  int get freeMb {
    final used = systemMb +
        apps.where((a) => a.running).fold<int>(0, (sum, a) => sum + a.memMb) +
        sessions.where((s) => s.running).fold<int>(0, (sum, s) => sum + s.memMb);
    return used >= totalMb ? 0 : totalMb - used;
  }

  int get usedMb => totalMb - freeMb;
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

/// How long ago, in words: "just now", "12 min ago", "9 h ago", "3 days ago".
String ago(int? unix, {DateTime? now}) {
  if (unix == null) return 'never';
  final s = (now ?? DateTime.now()).difference(DateTime.fromMillisecondsSinceEpoch(unix * 1000)).inSeconds;
  if (s < 90) return 'just now';
  if (s < 3600) return '${s ~/ 60} min ago';
  if (s < 172800) return '${s ~/ 3600} h ago';
  return '${s ~/ 86400} days ago';
}

/// What the user typed -> the server's address. Accepts "100.x.y.z", "homelab:8080", "homelab.example.com" or a full
/// http(s) URL. Without a scheme, an internet name (with a dot, not a Tailscale *.ts.net name) means https: the public
/// address goes through Cloudflare, which only keeps the sign-in through https. Addresses and Tailscale names mean http.
Uri? serverUri(String typed) {
  var text = typed.trim();
  if (text.isEmpty) return null;
  if (!text.contains('://')) {
    final host = text.split(RegExp(r'[:/]')).first.toLowerCase();
    final internet = RegExp(r'[a-z]').hasMatch(host) && host.contains('.') && !host.endsWith('.ts.net');
    text = '${internet ? 'https' : 'http'}://$text';
  }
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

/// The server did not answer at all (no connection, or no reply in time): the Pi or Tailscale is down.
class ServerDown extends ApiError {
  ServerDown() : super('Server down: the Pi is not answering');
}

/// A Cloudflare Access service token: lets the app through Access on a public address (non-browsers can't sign in there).
class AccessToken {
  const AccessToken(this.id, this.secret);
  final String id, secret;
  bool get isSet => id.isNotEmpty && secret.isNotEmpty;
}

class Api {
  Api(this.server, {this.token, this.access, http.Client? client, this.readTimeout = const Duration(seconds: 45)})
      : client = client ?? IOClient(HttpClient()..connectionTimeout = connectTimeout);
  final Uri server;
  String? token;
  final AccessToken? access;
  final http.Client client;

  /// No connection within this time means the server is down (the Pi is off, or Tailscale is). A connected but busy
  /// Pi (for example while Docker stops a big app) gets the longer [readTimeout] to answer.
  static const connectTimeout = Duration(seconds: 8);
  final Duration readTimeout;

  Future<Map<String, dynamic>> _call(String path, {Object? body, Duration timeout = const Duration(seconds: 45)}) async {
    final url = server.replace(path: path);
    final headers = {
      'content-type': 'application/json',
      if (token != null) 'authorization': 'Bearer $token',
      if (access?.isSet ?? false) ...{'CF-Access-Client-Id': access!.id, 'CF-Access-Client-Secret': access!.secret},
    };
    final http.Response res;
    try {
      res = await (body == null ? client.get(url, headers: headers) : client.post(url, headers: headers, body: jsonEncode(body))).timeout(timeout);
    } catch (_) {
      throw ServerDown(); // refused, unreachable or too slow
    }
    Map<String, dynamic> data;
    try {
      data = jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {
      // a web page instead of the dashboard: usually Cloudflare Access's sign-in page (or its refusal)
      if (utf8.decode(res.bodyBytes, allowMalformed: true).trimLeft().startsWith('<') || res.statusCode == 403) {
        throw ApiError('The address answered with a sign-in page, not the dashboard. If it uses Cloudflare Access, check the service token.');
      }
      throw ApiError('Unexpected answer (${res.statusCode})');
    }
    if (res.statusCode == 401 && token != null) throw LoggedOut();
    if (res.statusCode >= 400) throw ApiError(data['error'] ?? 'Error ${res.statusCode}');
    return data;
  }

  /// Whether the server asks for an authenticator code after the password (homelab-dash totp on the Pi).
  Future<bool> needsCode() async => (await _call('/api/login'))['totp'] == true;
  Future<void> login(String password, [String code = '']) async =>
      token = (await _call('/api/login', body: {'password': password, if (code.isNotEmpty) 'code': code}))['token'];
  /// A read-only key for the home-screen widget: it can read the summary and nothing else.
  Future<String> widgetKey() async => (await _call('/api/widget/key', body: const {}))['key'] as String;
  Future<Snapshot> snapshot() async => Snapshot.fromJson(await _call('/api/snapshot', timeout: readTimeout));
  Future<Map<String, dynamic>> action(String action, [String? target]) =>
      _call('/api/action', body: {'action': action, 'target': ?target}, timeout: const Duration(minutes: 6));
}
