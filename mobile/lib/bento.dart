// Layout, after MoneyMind's lib/bento.dart: wide windows (tablets, a phone on its side) get a dashboard of tiles
// instead of one column, and in landscape the navigation moves to a side rail. Phones held upright never reach 600.
import 'dart:math' as math;

import 'package:flutter/material.dart';

/// Room for a grid.
bool isWide(BuildContext context) => MediaQuery.sizeOf(context).width >= 600;

/// Landscape: height is scarce, so the navigation moves to the side.
bool hasRail(BuildContext context) => isWide(context) && MediaQuery.orientationOf(context) == Orientation.landscape;

const gap = 12.0;

/// Columns for [count] tiles when at most [most] fit: full, even rows instead of one tile left alone on the last.
int perRow(int count, int most) => count <= most ? math.max(1, count) : (count / (count / most).ceil()).ceil();

/// Tiles in rows of [n], each row as tall as its tallest tile. The tiles of a short last row widen to fill it.
class Rows extends StatelessWidget {
  const Rows(this.children, {super.key, required this.n});
  final List<Widget> children;
  final int n;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        for (var i = 0; i < children.length; i += n) ...[
          if (i > 0) const SizedBox(height: gap),
          IntrinsicHeight(
            child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (var k = i; k < math.min(i + n, children.length); k++) ...[
                if (k > i) const SizedBox(width: gap),
                Expanded(child: children[k]),
              ],
            ]),
          ),
        ],
      ]);
}

/// Cards of any height in as many columns as fit, in reading order. One column on a phone.
class Masonry extends StatelessWidget {
  const Masonry(this.children, {super.key, this.min = 320});
  final List<Widget> children;
  final double min;

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, box) {
        final n = ((box.maxWidth + gap) / (min + gap)).floor().clamp(1, math.max(2, children.length)).toInt(); // one card alone takes half, not all
        return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (var c = 0; c < n; c++) ...[
            if (c > 0) const SizedBox(width: gap),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                for (var i = c; i < children.length; i += n) ...[if (i > c) const SizedBox(height: gap), children[i]],
              ]),
            ),
          ],
        ]);
      });
}
