// One view of a terminal tab on the Pi (pi/userd.py): keys go out, output comes in. A round trip through Cloudflare can take most
// of a second, so nothing here waits for one: output is one reply that goes on, and keys leave while earlier ones are on their
// way (numbered, so the Pi puts them in order and takes each once). web/lib/shellLink.ts does the same.
import 'dart:async';

import 'package:http/http.dart' as http;

class ShellLink {
  ShellLink({
    required this.id,
    required this.stream,
    required this.ask,
    required this.open,
    required this.write,
    required this.lost,
    required this.ended,
    this.first = const Duration(seconds: 5),
    this.silent = const Duration(seconds: 40),
    this.pause = const Duration(seconds: 1),
  }) {
    _read();
  }

  final String id;
  final bool stream; // the Pi's service can do this; an older one gets one request at a time
  final Future<(int, List<int>)> Function(String method, String path, {List<int>? bytes, required Duration timeout}) ask; // status 0: no answer
  final Future<http.StreamedResponse?> Function(String path, Duration first) open; // null: no answer; a TimeoutException: none in time
  final void Function(List<int> bytes) write;
  final void Function() lost; // the Pi let go of this view, the tab is still there: open a new one
  final void Function() ended;
  final Duration first, silent, pause;

  static const _flying = 3; // input requests under way at once; what is typed beyond that goes together
  static const _misses = 20; // seconds without the Pi before giving up

  bool _over = false;
  StreamIterator<List<int>>? _parts;
  final _out = <int>[];
  int _sending = 0, _next = 0;

  /// The screen is done with this view.
  void close() {
    _over = true;
    _parts?.cancel();
  }

  void type(List<int> bytes) {
    _out.addAll(bytes);
    _flush();
  }

  bool _gap(int status) => status == 0 || status == 409 || (stream ? status >= 500 : status == 502); // a short one is not the end

  void _flush() {
    while (_out.isNotEmpty && _sending < (stream ? _flying : 1) && !_over) {
      final chunk = _out.take(8000).toList();
      _out.removeRange(0, chunk.length);
      _sending++;
      _deliver(chunk, stream ? '?n=${_next++}' : '').whenComplete(() {
        _sending--;
        _flush();
      });
    }
  }

  Future<void> _deliver(List<int> chunk, String number) async {
    for (var misses = 0; !_over;) {
      final (status, _) = await ask('POST', 'term/$id/input$number', bytes: chunk, timeout: const Duration(seconds: 15));
      // no reply: the same number again (the Pi knows if it has it). Without a number it could arrive twice.
      if (status == 200 || number.isEmpty || !_gap(status) || ++misses > _misses) return;
      await Future<void>.delayed(pause);
    }
  }

  Future<void> _read() async {
    var at = 0; // bytes of output so far: a new request goes on from there
    var flows = stream, flowed = false;
    void take(List<int> part) {
      final bytes = part.contains(0) ? [for (final b in part) if (b != 0) b] : part; // NUL: only a sign of life
      at += bytes.length;
      if (bytes.isNotEmpty && !_over) write(bytes);
    }

    for (var misses = 0; !_over;) {
      var heard = false, slow = false, status = 0;
      if (flows) {
        try {
          final res = await open('term/$id/output?from=$at&stream=1', first);
          status = res?.statusCode ?? 0;
          if (res != null) {
            final parts = _parts = StreamIterator(res.stream);
            // the Pi says something at once, then every 15 seconds; longer silence is a dead connection
            while (!_over && await parts.moveNext().timeout(heard ? silent : first)) {
              if (status != 200) continue;
              heard = flowed = true;
              take(parts.current);
            }
          }
        } on TimeoutException {
          slow = true;
        } catch (_) {} // the connection broke
        _parts?.cancel();
        _parts = null;
      } else {
        final (code, bytes) = await ask('GET', 'term/$id/output${stream ? '?from=$at' : ''}', timeout: const Duration(seconds: 40));
        status = code;
        heard = code == 200;
        if (heard) take(bytes);
      }
      if (_over) return;
      if (heard) {
        misses = 0;
      } else if (slow && !flowed) {
        flows = false; // something on the way holds streams back: ask for complete replies, again and again
      } else if (status == 404) {
        _over = true;
        return lost();
      } else if ((status == 200 || _gap(status)) && ++misses <= _misses) {
        await Future<void>.delayed(pause);
      } else {
        _over = true;
        return ended();
      }
    }
  }
}
