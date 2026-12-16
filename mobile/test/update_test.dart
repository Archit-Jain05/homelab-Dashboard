import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:homelab/update.dart';
import 'package:homelab/update_ui.dart';

/// A stand-in for GitHub's API and download host: what [release] answers with, and how.
class FakeGitHub {
  late final HttpServer server;
  late final String base;
  int status = 200;
  Map<String, Object?>? release;
  List<int> apk = List.filled(3000, 7);
  bool cutShort = false, hang = false;
  var downloads = 0;

  Future<void> start() async {
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    base = 'http://127.0.0.1:${server.port}';
    server.listen((req) async {
      final res = req.response;
      if (req.uri.path.endsWith('/releases/latest')) {
        res.statusCode = status;
        res.write(release == null ? '{}' : jsonEncode(release));
      } else if (req.uri.path.endsWith('.apk')) {
        downloads++;
        if (hang) {
          // promise all the bytes, send some, then say nothing more and keep the connection open
          final socket = await res.detachSocket(writeHeaders: false);
          socket.add(ascii.encode('HTTP/1.1 200 OK\r\ncontent-length: ${apk.length}\r\n\r\n'));
          socket.add(apk.sublist(0, 1000));
          await socket.flush();
          return;
        }
        if (cutShort) {
          // promise all the bytes, send some, and drop the connection
          final socket = await res.detachSocket(writeHeaders: false);
          socket.add(ascii.encode('HTTP/1.1 200 OK\r\ncontent-length: ${apk.length}\r\n\r\n'));
          socket.add(apk.sublist(0, 1000));
          await socket.flush();
          socket.destroy();
          return;
        }
        res.contentLength = apk.length;
        res.add(apk);
      } else {
        res.statusCode = 404;
      }
      await res.close();
    });
  }

  Updater get updater => Updater(api: base, repo: 'o/r', stall: const Duration(seconds: 2));

  Map<String, Object?> withApk(String tag, {String body = 'Notes here'}) => {
        'tag_name': tag,
        'body': body,
        'assets': [
          {'name': 'Homelab-Desk-Setup.exe', 'browser_download_url': '$base/dl/setup.exe', 'size': 5},
          {'name': 'Homelab-1.2.3.apk', 'browser_download_url': '$base/dl/Homelab-1.2.3.apk', 'size': apk.length},
        ],
      };
}

/// The rejected-version memory, kept in a variable instead of the phone's secure storage.
class _Memory extends UpdateMemory {
  String? value;
  @override
  Future<String?> rejected() async => value;
  @override
  Future<void> reject(String version) async => value = version;
}

class _Platform extends UpdatePlatform {
  _Platform({this.canInstall = true, this.result = 'started'});
  final bool canInstall;
  String result;
  final installed = <String>[];

  @override
  Future<({String version, bool canInstall})> info() async => (version: '1.0.0', canInstall: canInstall);

  @override
  Future<String> install(String path) async {
    installed.add(path);
    return result;
  }
}

class _Updater extends Updater {
  _Updater({this.update, this.checkError, this.downloadError, this.gate});
  final UpdateInfo? update;
  final String? checkError, downloadError;
  final Completer<void>? gate;
  var downloads = 0;
  var sawCancel = false;

  @override
  Future<UpdateInfo?> check(String current) async => checkError != null ? throw UpdateError(checkError!) : update;

  @override
  Future<File> download(UpdateInfo info, Directory dir, void Function(double) progress, {Future<void>? cancel}) async {
    downloads++;
    progress(0.4);
    cancel?.then((_) => sawCancel = true);
    if (gate != null) await Future.any([gate!.future, ?cancel]);
    if (sawCancel) throw UpdateError('Cancelled.');
    if (downloadError != null) throw UpdateError(downloadError!);
    dir.createSync(recursive: true); // sync: real async file work would hang inside a widget test
    return File('${dir.path}/Homelab-${info.version}.apk')..writeAsBytesSync([1]);
  }
}

const _newer = UpdateInfo(version: '1.2.3', notes: 'Cat Hop levels', apkUrl: 'https://x/a.apk', apkSize: 1);

void main() {
  test('versions compare as numbers, not text', () {
    expect(isNewer('v1.10.0', '1.9.0'), isTrue);
    expect(isNewer('1.10.0', '1.10.0'), isFalse);
    expect(isNewer('1.9.0', '1.10.0'), isFalse);
    expect(isNewer('2.0', '1.99.9'), isTrue);
    expect(isNewer('1.10.1+3', '1.10.0'), isTrue);
    expect(isNewer('v1.10.0', '1.10.0+9'), isFalse);
    expect(isNewer('junk', '1.0.0'), isFalse);
  });

  group('against GitHub', () {
    setUpAll(() => HttpOverrides.global = null); // the test binding would answer every request with 400
    late FakeGitHub gh;
    late Directory dir;
    setUp(() async {
      gh = FakeGitHub();
      await gh.start();
      dir = Directory('${Directory.systemTemp.createTempSync('hl-update').path}/updates');
    });
    tearDown(() async {
      await gh.server.close(force: true);
      try {
        dir.parent.deleteSync(recursive: true);
      } on FileSystemException {
        // still closing
      }
    });

    test('a newer release gives its version, notes and apk; the exe is ignored', () async {
      gh.release = gh.withApk('v1.2.3');
      final u = (await gh.updater.check('1.0.0'))!;
      expect((u.version, u.notes, u.apkSize), ('1.2.3', 'Notes here', 3000));
      expect(u.apkUrl, endsWith('Homelab-1.2.3.apk'));
    });

    test('the same or an older release is "up to date"', () async {
      gh.release = gh.withApk('v1.2.3');
      expect(await gh.updater.check('1.2.3'), isNull);
      expect(await gh.updater.check('1.10.0'), isNull);
    });

    test('failures are plain sentences', () async {
      Future<String> problem() async {
        try {
          await gh.updater.check('1.0.0');
        } on UpdateError catch (e) {
          return e.message;
        }
        return 'no error';
      }

      gh.status = 403; // GitHub's rate limit
      expect(await problem(), contains('limiting'));
      gh.status = 404;
      expect(await problem(), contains('No releases'));
      gh.status = 500;
      expect(await problem(), contains('500'));
      gh.status = 200;
      gh.release = {'tag_name': 'v1.2.3', 'assets': [{'name': 'notes.txt', 'browser_download_url': '${gh.base}/dl/notes.txt'}]};
      expect(await problem(), contains('no Android app file'));
      await gh.server.close(force: true); // offline
      expect(await problem(), contains('internet'));
    });

    test('an asset from somewhere else is never downloaded', () async {
      gh.release = {'tag_name': 'v1.2.3', 'assets': [{'name': 'a.apk', 'browser_download_url': 'https://evil.example/a.apk', 'size': 1}]};
      await expectLater(gh.updater.check('1.0.0'), throwsA(isA<UpdateError>()));
    });

    test('download reports progress, ends as an .apk and clears an earlier update', () async {
      gh.release = gh.withApk('v1.2.3');
      final u = (await gh.updater.check('1.0.0'))!;
      await dir.create(recursive: true);
      File('${dir.path}/Homelab-1.0.5.apk').writeAsBytesSync([1]);
      final seen = <double>[];
      final file = await gh.updater.download(u, dir, seen.add);
      expect(file.path, endsWith('Homelab-1.2.3.apk'));
      expect(file.lengthSync(), 3000);
      expect(seen.last, 1.0);
      expect(dir.listSync().map((f) => f.uri.pathSegments.last), ['Homelab-1.2.3.apk']);
    });

    test('an interrupted download leaves nothing behind and says so', () async {
      gh.release = gh.withApk('v1.2.3');
      final u = (await gh.updater.check('1.0.0'))!;
      gh.cutShort = true;
      await expectLater(gh.updater.download(u, dir, (_) {}), throwsA(isA<UpdateError>().having((e) => e.message, 'message', anyOf(contains('interrupted'), contains('stalled')))));
      expect(dir.listSync(), isEmpty);
    });

    test('cancelling stops a transfer that is waiting for bytes, at once, and deletes the partial file', () async {
      gh.release = gh.withApk('v1.2.3');
      final u = (await gh.updater.check('1.0.0'))!;
      gh.hang = true;
      final cancel = Completer<void>();
      final seen = <double>[];
      final run = gh.updater.download(u, dir, (p) {
        seen.add(p);
        if (p > 0.3) cancel.complete(); // some of it has arrived
      }, cancel: cancel.future);
      await expectLater(run.timeout(const Duration(seconds: 1)), throwsA(isA<UpdateError>().having((e) => e.message, 'message', 'Cancelled.')));
      expect(dir.listSync(), isEmpty);
    });

    test('a file of the wrong size is rejected', () async {
      gh.release = gh.withApk('v1.2.3');
      final u = (await gh.updater.check('1.0.0'))!;
      gh.apk = List.filled(10, 1); // GitHub says 3000, the file is 10
      await expectLater(gh.updater.download(u, dir, (_) {}), throwsA(isA<UpdateError>()));
      expect(dir.listSync(), isEmpty);
    });
  });

  group('the dialog', () {
    Widget app(Widget Function(BuildContext) child) => MaterialApp(home: Scaffold(body: Builder(builder: child)));

    testWidgets('shows the version and notes; Later just closes it', (tester) async {
      final p = _Platform();
      await tester.pumpWidget(app((c) => TextButton(onPressed: () => checkForUpdates(c, platform: p, updater: _Updater(update: _newer)), child: const Text('go'))));
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
      expect(find.text('Homelab 1.2.3 is available'), findsOneWidget);
      expect(find.text('Cat Hop levels'), findsOneWidget);
      await tester.tap(find.text('Later'));
      await tester.pumpAndSettle();
      expect(find.text('Homelab 1.2.3 is available'), findsNothing);
      expect(p.installed, isEmpty);
    });

    Future<_Updater> openAndStart(WidgetTester tester, {bool startDownload = false}) async {
      final up = _Updater(update: _newer, gate: Completer<void>()); // the download never finishes by itself
      final dir = Directory.systemTemp.createTempSync('hl-ui');
      addTearDown(() => dir.deleteSync(recursive: true));
      await tester.pumpWidget(app((c) => TextButton(onPressed: () => checkForUpdates(c, platform: _Platform(), updater: up, cacheDir: () async => dir), child: const Text('go'))));
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
      if (startDownload) {
        await tester.tap(find.text('Update'));
        await tester.pump();
        await tester.pump();
        expect(find.byType(LinearProgressIndicator), findsOneWidget);
      }
      return up;
    }

    testWidgets('before updating, a tap outside or Back closes it too', (tester) async {
      await openAndStart(tester);
      await tester.tapAt(const Offset(5, 5)); // the dimmed area
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsNothing);
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsOneWidget);
      await tester.binding.handlePopRoute(); // Android's Back
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsNothing);
    });

    testWidgets('Cancel mid-download stops it and closes the dialog', (tester) async {
      final up = await openAndStart(tester, startDownload: true);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(up.sawCancel, isTrue);
      expect(find.byType(AlertDialog), findsNothing);
    });

    testWidgets('Back or a tap outside mid-download also stops it and closes the dialog', (tester) async {
      var up = await openAndStart(tester, startDownload: true);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(up.sawCancel, isTrue);
      expect(find.byType(AlertDialog), findsNothing);
      up = await openAndStart(tester, startDownload: true);
      await tester.tapAt(const Offset(5, 5));
      await tester.pumpAndSettle();
      expect(up.sawCancel, isTrue);
      expect(find.byType(AlertDialog), findsNothing);
    });

    testWidgets('Later works after a failed download or the allow-installs prompt', (tester) async {
      final p = _Platform(result: 'permission');
      final dir = Directory.systemTemp.createTempSync('hl-ui');
      addTearDown(() => dir.deleteSync(recursive: true));
      await tester.pumpWidget(app((c) => TextButton(onPressed: () => checkForUpdates(c, platform: p, updater: _Updater(update: _newer), cacheDir: () async => dir), child: const Text('go'))));
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Update'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Allow installs'), findsOneWidget);
      await tester.tap(find.text('Later'));
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsNothing);
    });

    group('turning an update down', () {
      _Memory newStore() => _Memory();
      const newest = UpdateInfo(version: '1.3.0', notes: 'More', apkUrl: 'https://x/b.apk', apkSize: 1);

      Future<void> check(WidgetTester tester, _Memory store, UpdateInfo update, {required bool quiet, Directory? dir}) async {
        await tester.pumpWidget(app((c) => TextButton(onPressed: () => checkForUpdates(c, memory: store, quiet: quiet, platform: _Platform(), updater: _Updater(update: update), cacheDir: () async => dir ?? Directory.systemTemp), child: Text('go$quiet${update.version}'))));
        await tester.tap(find.text('go$quiet${update.version}'));
        await tester.pumpAndSettle();
      }

      testWidgets('Later is remembered: the start-up check stays silent about that version, a manual check still shows it', (tester) async {
        final store = newStore();
        await check(tester, store, _newer, quiet: true);
        expect(find.byType(AlertDialog), findsOneWidget); // nothing rejected yet
        await tester.tap(find.text('Later'));
        await tester.pumpAndSettle();
        expect(store.value, '1.2.3');
        await check(tester, store, _newer, quiet: true); // the next start
        expect(find.byType(AlertDialog), findsNothing);
        await check(tester, store, _newer, quiet: false); // the person changes their mind
        expect(find.text('Homelab 1.2.3 is available'), findsOneWidget);
      });

      testWidgets('a release newer than the one turned down is offered again', (tester) async {
        final store = newStore()..value = '1.2.3';
        await check(tester, store, newest, quiet: true);
        expect(find.text('Homelab 1.3.0 is available'), findsOneWidget);
        await tester.tap(find.text('Later'));
        await tester.pumpAndSettle();
        expect(store.value, '1.3.0');
      });

      testWidgets('Back, a tap outside and Cancel mid-download are all rejections too', (tester) async {
        for (final how in ['back', 'outside', 'cancel']) {
          final store = newStore();
          final up = _Updater(update: _newer, gate: Completer<void>());
          final dir = Directory.systemTemp.createTempSync('hl-ui');
          addTearDown(() => dir.deleteSync(recursive: true));
          await tester.pumpWidget(app((c) => TextButton(onPressed: () => checkForUpdates(c, memory: store, platform: _Platform(), updater: up, cacheDir: () async => dir), child: Text('go$how'))));
          await tester.tap(find.text('go$how'));
          await tester.pumpAndSettle();
          if (how == 'cancel') {
            await tester.tap(find.text('Update'));
            await tester.pump();
            await tester.pump();
            await tester.tap(find.text('Cancel'));
          } else if (how == 'back') {
            await tester.binding.handlePopRoute();
          } else {
            await tester.tapAt(const Offset(5, 5));
          }
          await tester.pumpAndSettle();
          expect(find.byType(AlertDialog), findsNothing, reason: how);
          expect(store.value, '1.2.3', reason: how);
        }
      });

      testWidgets('handing the file to Android is not a rejection', (tester) async {
        final store = newStore();
        final dir = Directory.systemTemp.createTempSync('hl-ui');
        addTearDown(() => dir.deleteSync(recursive: true));
        await check(tester, store, _newer, quiet: true, dir: dir);
        await tester.tap(find.text('Update'));
        await tester.pumpAndSettle();
        expect(find.byType(AlertDialog), findsNothing);
        expect(store.value, isNull);
      });
    });

    testWidgets('Update downloads, hands the file to Android and closes', (tester) async {
      final p = _Platform();
      final gate = Completer<void>();
      final up = _Updater(update: _newer, gate: gate);
      final dir = Directory.systemTemp.createTempSync('hl-ui');
      addTearDown(() => dir.deleteSync(recursive: true));
      await tester.pumpWidget(app((c) => TextButton(onPressed: () => checkForUpdates(c, platform: p, updater: up, cacheDir: () async => dir), child: const Text('go'))));
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Update'));
      await tester.pump();
      await tester.pump();
      expect(find.byType(LinearProgressIndicator), findsOneWidget);
      expect(find.text('Downloading 40%'), findsOneWidget);
      gate.complete();
      await tester.pumpAndSettle();
      expect(p.installed.single, endsWith('Homelab-1.2.3.apk'));
      expect(find.text('Homelab 1.2.3 is available'), findsNothing);
    });

    testWidgets('if installs from this app are not allowed yet, it says what to do and waits', (tester) async {
      final p = _Platform(result: 'permission');
      final dir = Directory.systemTemp.createTempSync('hl-ui');
      addTearDown(() => dir.deleteSync(recursive: true));
      await tester.pumpWidget(app((c) => TextButton(onPressed: () => checkForUpdates(c, platform: p, updater: _Updater(update: _newer), cacheDir: () async => dir), child: const Text('go'))));
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Update'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Allow installs from Homelab'), findsOneWidget);
      expect(find.text('Update'), findsOneWidget); // tap again once allowed
    });

    testWidgets('a failed download shows why and offers Try again', (tester) async {
      final p = _Platform();
      final dir = Directory.systemTemp.createTempSync('hl-ui');
      addTearDown(() => dir.deleteSync(recursive: true));
      await tester.pumpWidget(app((c) => TextButton(onPressed: () => checkForUpdates(c, platform: p, updater: _Updater(update: _newer, downloadError: 'The download was interrupted. Try again.'), cacheDir: () async => dir), child: const Text('go'))));
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Update'));
      await tester.pumpAndSettle();
      expect(find.text('The download was interrupted. Try again.'), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);
      expect(p.installed, isEmpty);
    });

    testWidgets('the manual check says "up to date" or why it could not tell; the start-up check stays silent', (tester) async {
      Future<void> run(bool quiet, _Updater u) async {
        await tester.pumpWidget(app((c) => TextButton(onPressed: () => checkForUpdates(c, quiet: quiet, platform: _Platform(), updater: u), child: Text('go$quiet'))));
        await tester.tap(find.text('go$quiet'));
        await tester.pumpAndSettle();
      }

      await run(false, _Updater());
      expect(find.text('You\'re up to date'), findsOneWidget);
      await tester.tap(find.text('OK'));
      await run(false, _Updater(checkError: 'Couldn\'t reach GitHub.'));
      expect(find.text('Couldn\'t reach GitHub.'), findsOneWidget);
      await tester.tap(find.text('OK'));
      await run(true, _Updater());
      expect(find.byType(AlertDialog), findsNothing);
      await run(true, _Updater(checkError: 'Couldn\'t reach GitHub.'));
      expect(find.byType(AlertDialog), findsNothing);
    });

    testWidgets('a build that cannot install updates (Play) shows nothing at all', (tester) async {
      await tester.pumpWidget(app((c) => TextButton(onPressed: () => checkForUpdates(c, platform: _Platform(canInstall: false), updater: _Updater(update: _newer)), child: const Text('go'))));
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsNothing);
    });
  });
}
