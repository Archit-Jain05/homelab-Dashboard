// Data from /api/snapshot and the calls to the dashboard server. Mirrors web/lib/homelab.ts: change both together.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';

/// One container of an app, with its own state.
class Part {
  Part.fromJson(Map<String, dynamic> j)
      : name = j['name'],
        state = j['state'],
        memMb = (j['memMb'] as num).toInt();
  final String name, state;
  final int memMb;
}

class App {
  App.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        name = j['name'],
        state = j['state'],
        running = j['running'],
        memMb = j['memMb'],
        port = j['port'],
        url = j['url'],
        protected = j['protected'],
        containers = [for (final c in (j['containers'] as List?) ?? const []) Part.fromJson(c)];
  final List<Part> containers; // empty from older helpers
  final String id, name, state;
  final bool running, protected;
  final int memMb;
  final int? port;
  final String? url; // its public address (the Pi's proxy), if any

  /// Where Open goes: its public address when the proxy has one, else its port on the Pi. Null: nothing to open.
  Uri? link(Uri server) => url != null ? Uri.parse(url!) : port == null ? null : server.replace(scheme: 'http', port: port, path: '/');
}

/// A Claude Code session open on the Pi now, wherever it was started. [managed]: it runs inside a project's server, which
/// already counts its memory.
class LiveSession {
  LiveSession.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        name = j['name'],
        where = j['where'],
        project = j['project'],
        busy = j['busy'] == true,
        managed = j['managed'] == true,
        startedAt = (j['startedAt'] as num).toInt(),
        memMb = (j['memMb'] as num).toInt();
  final String id, name, where;
  final String? project;
  final bool busy, managed;
  final int startedAt, memMb;
}

/// A Claude Code session that is not open now, whatever folder it was started in. Starting it goes on where it left off.
/// [gone]: its folder is no longer there.
class PastSession {
  PastSession.fromJson(Map<String, dynamic> j) : id = j['id'], name = j['name'], where = j['where'], lastAt = (j['lastAt'] as num).toInt(), gone = j['gone'] == true;
  final String id, name, where;
  final int lastAt;
  final bool gone;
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

/// One Claude account the sender says hi from (mirrors HiAccount in web/lib/homelab.ts): its own daily time (null: off) and last run.
class HiAccount {
  HiAccount.fromJson(Map<String, dynamic> j)
      : number = j['number'],
        label = j['label'] ?? '',
        at = j['at'],
        lastAt = j['lastAt'],
        lastOk = j['lastOk'];
  final int number;
  final String label;
  final String? at;
  final int? lastAt;
  final bool? lastOk;
}

/// The Claude "hi" sender (mirrors ClaudeHi in web/lib/homelab.ts): each account's daily time, the earliest of them or null, the last run, running now.
class ClaudeHi {
  ClaudeHi.fromJson(Map<String, dynamic> j)
      : at = j['at'],
        accounts = [for (final a in (j['accounts'] as List? ?? const [])) HiAccount.fromJson(a as Map<String, dynamic>)], // older helpers leave it out
        lastAt = j['lastAt'],
        lastOk = j['lastOk'],
        lastText = j['lastText'] ?? '',
        running = j['running'] ?? false;
  final String? at;
  final List<HiAccount> accounts;

  /// The daily times in a few words, "08:00" or "08:00 and 09:30", or null when none is set.
  String? get daily {
    final times = {for (final a in accounts) if (a.at != null) a.at!}.toList()..sort();
    return times.isNotEmpty ? times.join(' and ') : at;
  }

  final int? lastAt;
  final bool? lastOk;
  final String lastText; // "said/accounts", e.g. "2/2"
  final bool running;
}

/// The Pi itself (mirrors Host in web/lib/homelab.ts). load: the 1, 5 and 15 minute load averages.
class Host {
  Host.fromJson(Map<String, dynamic> j)
      : name = j['name'] ?? '',
        kernel = j['kernel'] ?? '',
        os = j['os'] ?? '',
        model = j['model'] ?? '',
        cpus = (j['cpus'] as num?)?.toInt() ?? 1,
        load = _numbers(j['load']);
  final String name, kernel, os, model;
  final int cpus;
  final List<double> load;

  /// How busy the processor is: the last minute's load per core, in percent.
  int get cpuPct => load.isEmpty ? 0 : (load.first / (cpus < 1 ? 1 : cpus) * 100).round();
}

/// A system service on the Pi: cloudflared, docker, ssh or smbd.
class Service {
  Service.fromJson(Map<String, dynamic> j)
      : name = j['name'],
        active = j['active'] == true;
  final String name;
  final bool active;
  String get label => const {'cloudflared': 'Cloudflare tunnel', 'docker': 'Docker', 'ssh': 'SSH', 'smbd': 'File sharing'}[name] ?? name;
}

/// A management site (Cloudflare, Vercel, Neon, ...), served in the snapshot so the web and the phone share one list.
class Portal {
  Portal.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        name = j['name'],
        url = j['url'],
        group = j['group'] ?? '';
  final String id, name, url, group;
}

List<double> _numbers(Object? list) => [for (final v in (list as List?) ?? const []) (v as num).toDouble()];

class Snapshot {
  Snapshot.fromJson(Map<String, dynamic> j)
      : totalMb = j['totalMb'],
        systemMb = j['systemMb'],
        tempC = j['tempC'],
        diskUsedPct = j['diskUsedPct'],
        diskGb = (j['diskGb'] as num?)?.toInt(),
        diskErrors = j['diskErrors'],
        uptimeS = (j['uptimeS'] as num?)?.toInt(),
        backupAt = j['backup']['at'],
        backupOk = j['backup']['ok'],
        backupRunning = j['backup']['running'],
        apps = [for (final a in j['apps']) App.fromJson(a)],
        sessions = [for (final s in j['sessions']) Session.fromJson(s)],
        live = [for (final s in (j['liveSessions'] as List?) ?? const []) LiveSession.fromJson(s)],
        past = j['pastSessions'] == null ? null : [for (final s in j['pastSessions'] as List) PastSession.fromJson(s)],
        alerts = [for (final a in j['alerts']) _alert(a)],
        alertsCleared = (j['alertsCleared'] as num?)?.toInt() ?? 0,
        memoryTrend = _numbers(j['trends']['memory']),
        tempTrend = _numbers(j['trends']['temp']),
        diskTrend = _numbers(j['trends']['disk']),
        loadTrend = _numbers(j['trends']['load']),
        rxTrend = _numbers(j['trends']['rx']),
        txTrend = _numbers(j['trends']['tx']),
        claudeHi = j['claudeHi'] == null ? null : ClaudeHi.fromJson(j['claudeHi']),
        host = j['host'] == null ? null : Host.fromJson(j['host']),
        fan = j['fan'] == null ? null : Fan.fromJson(j['fan']),
        services = [for (final s in (j['services'] as List?) ?? const []) Service.fromJson(s)],
        net = j['net'] == null ? null : (rx: (j['net']['rxBps'] as num).toInt(), tx: (j['net']['txBps'] as num).toInt()),
        portals = [for (final p in (j['portals'] as List?) ?? const []) Portal.fromJson(p)];

  final int totalMb, systemMb, tempC, diskUsedPct, diskErrors;
  final int? diskGb, uptimeS, backupAt;
  final bool backupOk, backupRunning;
  final List<App> apps;
  final List<Session> sessions; // the projects in ~/repos, each with a session server that can be started
  final List<LiveSession> live; // every Claude session open on the Pi now; empty from older helpers
  final List<PastSession>? past; // every other session ever started on the Pi, the latest first; null from older helpers
  final List<({String text, int at, bool attention, String detail})> alerts; // the last 14 days, since Alerts was last cleared
  final int alertsCleared; // when Alerts was last cleared (unix time, 0: never); the rest is in Api.alertHistory
  final List<double> memoryTrend, tempTrend, diskTrend, loadTrend, rxTrend, txTrend; // one reading a minute, oldest first
  // Older helpers leave these out: null or empty.
  final ClaudeHi? claudeHi;
  final Host? host;
  final List<Service> services;
  final Fan? fan; // null: no fan service, or an older helper
  final ({int rx, int tx})? net; // bytes a second, now
  final List<Portal> portals;

  /// Claude on the Pi: how many sessions run (open ones, and project servers with none open yet) and the memory they hold.
  int get claudeCount => live.length + sessions.where((p) => p.running && !live.any((l) => l.managed && l.project == p.name)).length;
  int get claudeMb =>
      sessions.where((p) => p.running).fold<int>(0, (sum, p) => sum + p.memMb) + live.where((l) => !l.managed).fold<int>(0, (sum, l) => sum + l.memMb);

  int get freeMb {
    final used = systemMb +
        apps.where((a) => a.running).fold<int>(0, (sum, a) => sum + a.memMb) +
        claudeMb;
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

/// Bytes a second, in words: "860 B/s", "182 kB/s", "1.4 MB/s".
String rate(num bps) => bps >= 1e6 ? '${(bps / 1e6).toStringAsFixed(1)} MB/s' : bps >= 1000 ? '${(bps / 1000).round()} kB/s' : '${bps.round()} B/s';

/// How long the Pi has been up: "40 min", "12 h 31 min", "3 days 4 h".
String span(int seconds) {
  final m = seconds ~/ 60, h = m ~/ 60, d = h ~/ 24;
  if (d > 0) return '$d ${d == 1 ? 'day' : 'days'} ${h % 24} h';
  if (h > 0) return '$h h ${m % 60} min';
  return '$m min';
}

({String text, int at, bool attention, String detail}) _alert(dynamic a) =>
    (text: a['text'] as String, at: a['at'] as int, attention: a['attention'] as bool, detail: a['detail'] as String? ?? '');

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
  /// True when 5 wrong passwords in a row locked the login: then an authenticator code must come with the password.
  Future<bool> needsCode() async => (await _call('/api/login'))['locked'] == true;
  Future<void> login(String password, [String code = '']) async =>
      token = (await _call('/api/login', body: {'password': password, if (code.isNotEmpty) 'code': code}))['token'];
  /// The account panel: whether the authenticator is on and how many backup codes are left.
  Future<({bool totp, int backupLeft})> account() async {
    final j = await _call('/api/account');
    return (totp: j['totp'] == true, backupLeft: (j['backupLeft'] as num?)?.toInt() ?? 0);
  }

  /// Every browser and phone must log in again afterwards (this one included); widget keys keep working.
  Future<void> changePassword(String current, String code, String next) =>
      _call('/api/account/password', body: {'current': current, if (code.isNotEmpty) 'code': code, 'next': next});
  /// A read-only key for the home-screen widget: it can read the summary and nothing else.
  Future<String> widgetKey() async => (await _call('/api/widget/key', body: const {}))['key'] as String;
  /// The terminal (web/app/api/shell): raw bytes both ways. [unlock] is the token the terminal's own password gave,
  /// kept in memory only. Never throws for an HTTP error: the caller reads the status.
  Future<http.Response> shell(String method, String path, {List<int>? body, String unlock = '', Duration? timeout}) async {
    final req = _shell(method, path, unlock);
    if (body != null) req.bodyBytes = body;
    try {
      final wait = timeout ?? readTimeout;
      return await http.Response.fromStream(await client.send(req).timeout(wait)).timeout(wait);
    } catch (_) {
      throw ServerDown(); // refused, unreachable or too slow
    }
  }

  /// The terminal's output as one reply that goes on. Null: no connection. Throws a TimeoutException when nothing came within [first].
  Future<http.StreamedResponse?> shellStream(String path, {String unlock = '', required Duration first}) async {
    try {
      return await client.send(_shell('GET', path, unlock)).timeout(first);
    } on TimeoutException {
      rethrow;
    } catch (_) {
      return null;
    }
  }

  /// [path] may end in a query.
  http.Request _shell(String method, String path, String unlock) {
    final [where, ...query] = path.split('?');
    return http.Request(method, server.replace(path: '/api/shell/$where', query: query.isEmpty ? null : query.single))
      ..headers.addAll({
        if (token != null) 'authorization': 'Bearer $token',
        if (unlock.isNotEmpty) 'x-homelab-unlock': unlock,
        if (access?.isSet ?? false) ...{'CF-Access-Client-Id': access!.id, 'CF-Access-Client-Secret': access!.secret},
      });
  }

  /// The notification switches, and the channel and key this phone needs to receive them (web/app/api/notify).
  Future<NotifyInfo> notifyInfo() async => NotifyInfo.fromJson(await _call('/api/notify'));
  Future<void> notifySet(Map<String, Object> change) => _call('/api/notify', body: change);

  /// Every alert the Pi kept (60 days), newest first, cleared or not (web/app/api/alerts).
  Future<List<({String text, int at, bool attention, String detail})>> alertHistory() async => [for (final a in (await _call('/api/alerts'))['alerts']) _alert(a)];
  /// Alerts starts over on every phone and browser; the history keeps what was there.
  Future<void> clearAlerts() => _call('/api/alerts', body: const {'clear': true});

  Future<Snapshot> snapshot() async => Snapshot.fromJson(await _call('/api/snapshot', timeout: readTimeout));
  Future<Map<String, dynamic>> action(String action, [String? target]) =>
      _call('/api/action', body: {'action': action, 'target': ?target}, timeout: const Duration(minutes: 6));
}

/// The Pi's fan (web/lib/homelab.ts Fan). A fan held off still comes on at [high].
class Fan {
  Fan.fromJson(Map<String, dynamic> j) : on = j['on'] == true, mode = j['mode'] as String, high = j['high'] as int, low = j['low'] as int;
  final bool on;
  final String mode; // auto, on or off
  final int high, low;
  String get note => switch (mode) { 'on' => 'Kept on until you change it', 'off' => 'Kept off, but comes on at $high °C', _ => 'On at $high °C, off at $low °C' };
}

/// What the Pi's notification service offers (web/lib/homelab.ts NotifyInfo). ready: the outside watcher answers.
class NotifyInfo {
  NotifyInfo.fromJson(Map<String, dynamic> j)
    : types = [for (final t in j['types']) (id: t['id'] as String, name: t['name'] as String, about: t['about'] as String, on: t['on'] as bool)],
      ready = j['push']['ready'] == true,
      topic = j['push']['topic'] as String? ?? '',
      key = j['push']['key'] as String? ?? '';
  final List<({String id, String name, String about, bool on})> types;
  final bool ready;
  final String topic, key;
}

/// One line in the notification drawer: something wrong right now ([now]), or an alert the Pi sent.
/// Mirrors web/lib/notices.ts: the same ids, so a mark means the same thing on both.
class Notice {
  const Notice(this.id, this.text, {this.at, this.tone = 'info', this.now = false, this.start, this.detail = ''});
  final String id, text, detail;
  final int? at;
  final String tone; // bad, warn or info
  final bool now;
  final String? start; // a stopped app's id: the drawer offers Start
}

const _critical = {'cloudflared': 'The Cloudflare tunnel', 'docker': 'Docker', 'ssh': 'SSH'};

/// Problems now first, then the Pi's alerts as they come (newest first).
List<Notice> notices(Snapshot d) => [
      for (final a in d.apps)
        if (a.state != 'running')
          Notice('app:${a.id}:${a.state}', '${a.name} is ${a.state}', tone: a.state == 'stopped' ? 'bad' : 'warn', now: true, start: a.state == 'stopped' ? a.id : null),
      for (final s in d.services)
        if (!s.active && _critical.containsKey(s.name)) Notice('svc:${s.name}', '${_critical[s.name]} is down', tone: 'bad', now: true),
      if (d.lowMemory) const Notice('mem:low', 'Memory is low', tone: 'warn', now: true),
      if (d.tempC >= 60) Notice('temp:hot', 'The Pi is hot (${d.tempC} °C)', tone: 'warn', now: true),
      if (d.diskErrors > 0) Notice('disk:${d.diskErrors}', '${d.diskErrors} disk ${d.diskErrors == 1 ? 'error' : 'errors'} since the last restart', tone: 'bad', now: true),
      if (d.backupAt != null && !d.backupOk && !d.backupRunning) Notice('backup:${d.backupAt}', 'The last backup failed', at: d.backupAt, tone: 'bad', now: true),
      for (final a in d.alerts) Notice('alert:${a.at}:${a.text}', a.text, at: a.at, tone: a.attention ? 'warn' : 'info', detail: a.detail),
    ];

/// Read marks for notices that still exist, so a problem that comes back is unread again.
List<String> keepRead(List<String> read, List<Notice> list) => [for (final id in read) if (list.any((n) => n.id == id)) id];
int unread(List<Notice> list, List<String> read) => list.where((n) => !read.contains(n.id)).length;
