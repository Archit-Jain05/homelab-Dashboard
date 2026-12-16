import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';

const _repo = 'Archit-Jain05/homelab-Dashboard';
const _api = 'https://api.github.com';

class UpdateError implements Exception {
  UpdateError(this.message);
  final String message;
  @override
  String toString() => message;
}

/// A newer release: its version, what's new, and the APK to download.
class UpdateInfo {
  const UpdateInfo({required this.version, required this.notes, required this.apkUrl, required this.apkSize});
  final String version, notes, apkUrl;
  final int apkSize;
}

/// True when [latest] is a higher version than [current]. Versions are dotted numbers; a leading
/// "v" and anything after a "+" or "-" are ignored, and missing parts count as 0.
bool isNewer(String latest, String current) {
  List<int> parts(String v) => [for (final p in v.trim().replaceFirst(RegExp('^[vV]'), '').split(RegExp('[+-]')).first.split('.')) int.tryParse(p) ?? 0];
  final (a, b) = (parts(latest), parts(current));
  for (var i = 0; i < (a.length > b.length ? a.length : b.length); i++) {
    final (x, y) = (i < a.length ? a[i] : 0, i < b.length ? b[i] : 0);
    if (x != y) return x > y;
  }
  return false;
}

/// What the phone side says about this app: its version and whether this build may install updates
/// (the Play build may not, and iOS can't).
class UpdatePlatform {
  const UpdatePlatform();
  static const _channel = MethodChannel('homelab/update');

  Future<({String version, bool canInstall})> info() async {
    try {
      final m = await _channel.invokeMapMethod<String, Object?>('info');
      return (version: m?['version'] as String? ?? '0', canInstall: m?['canInstall'] == true);
    } on MissingPluginException {
      return (version: '0', canInstall: false); // not Android, or a test
    } on PlatformException {
      return (version: '0', canInstall: false);
    }
  }

  /// "started", "permission" (the settings page to allow installs was opened), or "unsupported".
  Future<String> install(String path) async {
    try {
      return await _channel.invokeMethod<String>('install', {'path': path}) ?? 'unsupported';
    } on MissingPluginException {
      return 'unsupported';
    }
  }
}

/// Looks for a newer release on GitHub and downloads its APK. [api] is only different in tests.
class Updater {
  Updater({this.api = _api, this.repo = _repo, this.stall = const Duration(seconds: 30)});
  final String api, repo;

  /// How long a download may go without a byte before it's given up on.
  final Duration stall;

  /// The newest release if it's newer than [current], null if you're up to date.
  /// Throws [UpdateError] with a sentence to show when it can't tell.
  Future<UpdateInfo?> check(String current) async {
    final Map<String, dynamic> release;
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 10);
    try {
      final req = await client.getUrl(Uri.parse('$api/repos/$repo/releases/latest'));
      req.headers
        ..set(HttpHeaders.acceptHeader, 'application/vnd.github+json')
        ..set(HttpHeaders.userAgentHeader, 'Homelab-update-check');
      final res = await req.close().timeout(const Duration(seconds: 20));
      final text = await res.transform(utf8.decoder).join();
      if (res.statusCode == 403 || res.statusCode == 429) throw UpdateError('GitHub is limiting update checks right now. Try again in a while.');
      if (res.statusCode == 404) throw UpdateError('No releases were found.');
      if (res.statusCode != 200) throw UpdateError('GitHub answered ${res.statusCode}. Try again later.');
      release = jsonDecode(text) as Map<String, dynamic>;
    } on UpdateError {
      rethrow;
    } on IOException {
      throw UpdateError('Couldn\'t reach GitHub. Check your internet connection.');
    } on TimeoutException {
      throw UpdateError('GitHub took too long to answer. Try again later.');
    } on FormatException {
      throw UpdateError('GitHub\'s answer wasn\'t understood. Try again later.');
    } finally {
      client.close();
    }
    final tag = release['tag_name'] as String? ?? '';
    if (!isNewer(tag, current)) return null;
    final assets = (release['assets'] as List?)?.whereType<Map<String, dynamic>>() ?? const [];
    final apk = assets.where((a) => (a['name'] as String? ?? '').toLowerCase().endsWith('.apk')).firstOrNull;
    final url = apk?['browser_download_url'] as String?;
    // Only this repo's own release files; whatever the answer said, nothing else is downloaded.
    if (url == null || !url.startsWith('https://github.com/$repo/releases/download/') && !url.startsWith('$api/')) {
      throw UpdateError('Version ${tag.replaceFirst(RegExp('^[vV]'), '')} is out, but its release has no Android app file yet.');
    }
    return UpdateInfo(version: tag.replaceFirst(RegExp('^[vV]'), ''), notes: (release['body'] as String? ?? '').trim(), apkUrl: url, apkSize: (apk!['size'] as num?)?.toInt() ?? 0);
  }

  /// Downloads the APK into [dir], reporting 0..1 through [progress]. A half-finished file is
  /// never kept: it is deleted if the download stops, is cancelled or the size is wrong.
  /// Completing [cancel] stops the transfer at once (even if no bytes are arriving) and ends with
  /// an [UpdateError] saying `Cancelled.`.
  Future<File> download(UpdateInfo info, Directory dir, void Function(double) progress, {Future<void>? cancel}) async {
    await dir.create(recursive: true);
    for (final old in dir.listSync().whereType<File>()) {
      old.deleteSync(); // an earlier update's leftovers
    }
    final part = File('${dir.path}/Homelab-${info.version}.apk.part');
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 15);
    IOSink? sink;
    var stopped = false;
    cancel?.then((_) {
      stopped = true;
      client.close(force: true); // breaks a transfer that is waiting for bytes too
    });
    try {
      final req = await client.getUrl(Uri.parse(info.apkUrl));
      req.headers.set(HttpHeaders.userAgentHeader, 'Homelab-update');
      final res = await req.close().timeout(const Duration(seconds: 30));
      if (res.statusCode != 200) throw UpdateError('The download failed (error ${res.statusCode}). Try again later.');
      final total = res.contentLength > 0 ? res.contentLength : info.apkSize;
      sink = part.openWrite();
      var got = 0;
      await for (final chunk in res.timeout(stall)) {
        if (stopped) throw UpdateError('Cancelled.');
        sink.add(chunk);
        got += chunk.length;
        if (total > 0) progress((got / total).clamp(0.0, 1.0));
      }
      await sink.close();
      sink = null;
      if (info.apkSize > 0 && got != info.apkSize) throw UpdateError('The download was interrupted. Try again.');
      final done = File(part.path.substring(0, part.path.length - '.part'.length));
      return await part.rename(done.path);
    } on UpdateError {
      rethrow;
    } on IOException {
      throw UpdateError(stopped ? 'Cancelled.' : 'The download was interrupted. Check your internet connection and try again.');
    } on TimeoutException {
      throw UpdateError(stopped ? 'Cancelled.' : 'The download stalled. Try again.');
    } finally {
      client.close(force: true);
      await sink?.close().catchError((Object _) {});
      if (part.existsSync()) part.deleteSync(); // anything but success leaves nothing behind
    }
  }
}
