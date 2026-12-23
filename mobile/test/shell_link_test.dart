import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:homelab/shell_link.dart';
import 'package:http/http.dart' as http;

const _tick = Duration(milliseconds: 20);

Future<void> until(bool Function() ok) async {
  for (var i = 0; i < 200 && !ok(); i++) {
    await Future<void>.delayed(const Duration(milliseconds: 5));
  }
  expect(ok(), isTrue);
}

void main() {
  test('output comes from one request, without the signs of life, and goes on after a cut', () async {
    final asked = <String>[];
    var parts = StreamController<List<int>>();
    var status = 200, text = '', ended = 0;
    final link = ShellLink(
      id: 'v',
      stream: true,
      ask: (_, _, {bytes, required timeout}) async => (200, <int>[]),
      open: (path, _) async {
        asked.add(path);
        if (status != 200) return http.StreamedResponse(Stream.value(utf8.encode('{}')), status);
        parts = StreamController<List<int>>()..add([0]);
        return http.StreamedResponse(parts.stream, 200);
      },
      write: (b) => text += utf8.decode(b),
      lost: () => fail('the view is still there'),
      ended: () => ended++,
      pause: _tick,
    );
    await until(() => asked.length == 1);
    await Future<void>.delayed(_tick);
    parts.add([...utf8.encode('one '), 0]);
    await until(() => text == 'one ');
    parts.add(utf8.encode('two'));
    await until(() => text == 'one two');
    expect(asked, ['term/v/output?from=0&stream=1']);
    parts.addError(http.ClientException('gone'));
    await until(() => asked.length == 2);
    expect(asked.last, 'term/v/output?from=7&stream=1');
    status = 410;
    await Future<void>.delayed(_tick);
    await parts.close();
    await until(() => ended == 1);
    link.close();
  });

  test('a stream held back on the way: complete replies instead', () async {
    final asked = <String>[];
    var text = '';
    late final ShellLink link;
    link = ShellLink(
      id: 'v',
      stream: true,
      ask: (_, path, {bytes, required timeout}) async {
        asked.add(path);
        if (asked.length > 2) await Future<void>.delayed(_tick);
        return (200, asked.length > 2 ? <int>[] : utf8.encode('ab'));
      },
      open: (_, first) => Completer<http.StreamedResponse?>().future.timeout(first),
      write: (b) => text += utf8.decode(b),
      lost: () {},
      ended: () {},
      first: _tick,
    );
    await until(() => text == 'abab');
    expect(asked.take(2), ['term/v/output?from=0', 'term/v/output?from=2']);
    link.close();
  });

  test('keys leave without waiting, numbered, and again when a reply is lost', () async {
    final asked = <String>[], got = <int, String>{};
    final link = ShellLink(
      id: 'v',
      stream: true,
      ask: (_, path, {bytes, required timeout}) async {
        asked.add(path);
        got[int.parse(path.split('=').last)] = utf8.decode(bytes!);
        await Future<void>.delayed(_tick);
        return (path.endsWith('n=1') && asked.where((p) => p == path).length == 1 ? 0 : 200, <int>[]); // the first reply to n=1 gets lost
      },
      open: (_, _) => Completer<http.StreamedResponse?>().future,
      write: (_) {},
      lost: () {},
      ended: () {},
      pause: _tick,
    );
    for (final c in 'abcdef'.split('')) {
      link.type(utf8.encode(c));
    }
    expect(asked, ['term/v/input?n=0', 'term/v/input?n=1', 'term/v/input?n=2']); // three on their way; the rest goes together
    await until(() => asked.where((p) => p.endsWith('n=1')).length == 2);
    await until(() => got.length == 4);
    expect([for (var i = 0; i < 4; i++) got[i]].join(), 'abcdef');
    link.close();
  });
}
