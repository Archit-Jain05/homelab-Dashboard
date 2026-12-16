import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:path_provider/path_provider.dart';

import 'theme.dart';
import 'update.dart';

/// The version a person turned down, kept on this phone so the check at start-up stays quiet about it
/// (a newer release is offered again, and "Check for updates" always shows it). Tests swap it for a map.
class UpdateMemory {
  const UpdateMemory();
  static const _key = 'rejectedUpdate';

  Future<String?> rejected() async {
    try {
      return await const FlutterSecureStorage().read(key: _key);
    } catch (_) {
      return null; // unreadable storage: offer it, which is the harmless way to be wrong
    }
  }

  Future<void> reject(String version) async {
    try {
      await const FlutterSecureStorage().write(key: _key, value: version);
    } catch (_) {}
  }
}

var _startupDone = false;

/// The check when the app opens, once per run of the app (signing in again doesn't ask twice).
Future<void> checkAtStart(BuildContext context) {
  if (_startupDone) return Future.value();
  _startupDone = true;
  return checkForUpdates(context, quiet: true);
}

/// Looks for an update and, if there is one, offers it. [quiet] (the check at start-up) says nothing when
/// there's none or when it can't tell; the Account panel's button says everything. Does nothing on a build
/// that can't install updates. Turning an update down (Later, Back, a tap outside, Cancel) is remembered in
/// [memory]: a quiet check then stays silent about that version, while a newer one is offered as usual and a
/// manual check always shows it.
Future<void> checkForUpdates(
  BuildContext context, {
  bool quiet = false,
  UpdateMemory memory = const UpdateMemory(),
  UpdatePlatform platform = const UpdatePlatform(),
  Updater? updater,
  Future<Directory> Function() cacheDir = getTemporaryDirectory,
}) async {
  final app = await platform.info();
  if (!app.canInstall || !context.mounted) return;
  final found = updater ?? Updater();
  UpdateInfo? update;
  try {
    update = await found.check(app.version);
  } on UpdateError catch (e) {
    if (!quiet && context.mounted) await _say(context, 'Check for updates', e.message);
    return;
  }
  if (!context.mounted) return;
  if (quiet && update != null && update.version == await memory.rejected()) return;
  if (!context.mounted) return;
  if (update == null) {
    if (!quiet) await _say(context, 'You\'re up to date', 'Homelab ${app.version} is the newest version.');
    return;
  }
  final offered = update;
  await showDialog<void>(
    context: context,
    builder: (_) => UpdateDialog(update: offered, updater: found, platform: platform, cacheDir: cacheDir, current: app.version, onRejected: () => memory.reject(offered.version)),
  );
}

Future<void> _say(BuildContext context, String title, String body) => showDialog<void>(
  context: context,
  builder: (context) => AlertDialog(
    title: Text(title),
    content: Text(body),
    actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('OK'))],
  ),
);

/// The new version with its notes and Update / Later; Update downloads it with a progress bar, then Android's
/// own installer takes over. It closes from every state: Later, Cancel, a tap outside and Back.
class UpdateDialog extends StatefulWidget {
  const UpdateDialog({super.key, required this.update, required this.updater, required this.platform, required this.cacheDir, required this.current, this.onRejected});
  final UpdateInfo update;
  final Updater updater;
  final UpdatePlatform platform;
  final Future<Directory> Function() cacheDir;
  final String current;

  /// Called when the dialog closes without installing (Later, Back, a tap outside or Cancel).
  final VoidCallback? onRejected;

  @override
  State<UpdateDialog> createState() => _UpdateDialogState();
}

class _UpdateDialogState extends State<UpdateDialog> {
  double? progress; // null: not downloading
  String? problem, hint;
  var _cancel = Completer<void>();
  var _handedOff = false; // Android's installer has the file: not a rejection
  Future<void>? _running; // the download in progress, so Cancel can wait for it to clean up

  /// Stops a download in progress (a no-op otherwise). The file it was writing is deleted.
  void _stop() {
    if (!_cancel.isCompleted) _cancel.complete();
  }

  Future<void> _go() => _running = _download();

  Future<void> _download() async {
    _cancel = Completer<void>();
    setState(() {
      progress = 0;
      problem = hint = null;
    });
    try {
      final dir = Directory('${(await widget.cacheDir()).path}/updates');
      final apk = await widget.updater.download(widget.update, dir, (p) {
        if (mounted) setState(() => progress = p);
      }, cancel: _cancel.future);
      switch (await widget.platform.install(apk.path)) {
        case 'started':
          _handedOff = true;
          if (mounted) Navigator.pop(context); // Android's installer is on screen now
        case 'permission':
          if (mounted) {
            setState(() {
              progress = null;
              hint = 'Allow installs from Homelab on the page that just opened, then come back and tap Update again.';
            });
          }
        default:
          if (mounted) {
            setState(() {
              progress = null;
              problem = 'This version of the app can\'t install updates itself.';
            });
          }
      }
    } on UpdateError catch (e) {
      if (mounted) {
        setState(() {
          progress = null;
          problem = _cancel.isCompleted ? null : e.message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final u = widget.update;
    // Back, a tap outside, Later and Cancel all close it; leaving mid-download stops the download.
    return PopScope(
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) {
          _stop();
          if (!_handedOff) widget.onRejected?.call();
        }
      },
      child: AlertDialog(
        title: Text('Homelab ${u.version} is available'),
        content: SizedBox(
          width: 360,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 8,
              children: [
                Text('You have ${widget.current}.', style: t.bodyMedium!.copyWith(color: muted)),
                if (u.notes.isNotEmpty) Text(u.notes, style: t.bodyMedium),
                if (progress != null) ...[
                  const SizedBox(height: 8),
                  LinearProgressIndicator(value: progress! > 0 ? progress : null),
                  Text(progress! > 0 ? 'Downloading ${(progress! * 100).round()}%' : 'Starting download…', style: t.bodySmall!.copyWith(color: muted)),
                ],
                if (hint != null) Text(hint!, style: t.bodyMedium),
                if (problem != null) Text(problem!, style: t.bodyMedium!.copyWith(color: Theme.of(context).colorScheme.error)),
              ],
            ),
          ),
        ),
        actions: progress != null
            ? [
                TextButton(
                  onPressed: () async {
                    _stop();
                    await _running; // its partial file is gone before the dialog closes
                    if (context.mounted) Navigator.pop(context);
                  },
                  child: const Text('Cancel'),
                ),
              ]
            : [
                TextButton(onPressed: () => Navigator.pop(context), child: const Text('Later')),
                FilledButton(onPressed: _go, child: Text(problem != null ? 'Try again' : 'Update')),
              ],
      ),
    );
  }
}
