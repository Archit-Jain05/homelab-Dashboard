// Tokens: keep in step with DESIGN.md and web/app/globals.css. The look follows MoneyMind (Archit's own app):
// Rubik for text, Geist Mono for readings and the one hero figure, glass-sheened tiles on a near-black ground.

import 'package:flutter/material.dart';

const ground = Color(0xFF0B0B0C);
const surface = Color(0xFF141416);
const raised = Color(0xFF1C1C1F);
const line = Color(0xFF26262A);
const ink = Color(0xFFF2F2F0);
const muted = Color(0xFFA3A3A9);
const accent = Color(0xFF33DBF5);
// States: always written beside the colour, never colour alone.
const ok = Color(0xFF4ADE80);
const warn = Color(0xFFF9A53F);
const bad = Color(0xFFFB8A8A);

/// App series for the memory bar (same order as web/lib/homelab.ts): an app keeps its colour by its place in id order.
const series = [Color(0xFF33DBF5), Color(0xFF7B8CFF), Color(0xFFC08BFF), Color(0xFF9FB3C8), Color(0xFFF07FC4), Color(0xFF2F9E94), Color(0xFFB9C46A), Color(0xFF4A78C8)];
const systemColour = Color(0xFF55555C);
const sessionsColour = Color(0xFFD7C49E); // Claude sessions in the memory bar (web: SESSIONS)

const tnum = [FontFeature.tabularFigures()];

/// Readings and values: monospace with tabular figures, so numbers line up and read as data.
TextStyle mono(double size, {double weight = 500, Color color = ink}) => TextStyle(
      fontFamily: 'GeistMono',
      fontFamilyFallback: const ['Rubik'],
      fontSize: size,
      fontWeight: weight >= 600 ? FontWeight.w600 : FontWeight.w500,
      fontVariations: [FontVariation('wght', weight)],
      fontFeatures: tnum,
      color: color,
      height: 1.2,
    );

const small = TextStyle(fontSize: 12.5, color: muted, height: 1.35);

final theme = ThemeData(
  useMaterial3: true,
  brightness: Brightness.dark,
  fontFamily: 'Rubik',
  scaffoldBackgroundColor: ground,
  colorScheme: const ColorScheme.dark(
    primary: accent,
    onPrimary: ground,
    secondary: accent,
    onSecondary: ground,
    surface: ground,
    onSurface: ink,
    onSurfaceVariant: muted,
    surfaceContainerLowest: ground,
    surfaceContainerLow: surface,
    surfaceContainer: surface,
    surfaceContainerHigh: raised,
    surfaceContainerHighest: raised,
    outline: muted,
    outlineVariant: line,
    error: bad,
    onError: ground,
  ),
  dividerTheme: const DividerThemeData(color: line, thickness: 1, space: 1),
  textSelectionTheme: TextSelectionThemeData(cursorColor: accent, selectionColor: accent.withValues(alpha: 0.3), selectionHandleColor: accent),
  filledButtonTheme: FilledButtonThemeData(
    style: FilledButton.styleFrom(
      minimumSize: const Size(64, 48),
      shape: const StadiumBorder(),
      padding: const EdgeInsets.symmetric(horizontal: 20),
      textStyle: const TextStyle(fontFamily: 'Rubik', fontSize: 15, fontWeight: FontWeight.w600),
    ),
  ),
  outlinedButtonTheme: OutlinedButtonThemeData(
    style: OutlinedButton.styleFrom(
      minimumSize: const Size(48, 44),
      foregroundColor: ink,
      backgroundColor: raised,
      side: const BorderSide(color: line),
      shape: const StadiumBorder(),
      padding: const EdgeInsets.symmetric(horizontal: 14),
      textStyle: const TextStyle(fontFamily: 'Rubik', fontSize: 14, fontWeight: FontWeight.w500),
    ),
  ),
  textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(minimumSize: const Size(48, 44), foregroundColor: ink, textStyle: const TextStyle(fontFamily: 'Rubik', fontSize: 14, fontWeight: FontWeight.w500))),
  iconButtonTheme: IconButtonThemeData(style: IconButton.styleFrom(foregroundColor: muted, minimumSize: const Size(48, 48))),
  inputDecorationTheme: InputDecorationTheme(
    filled: true,
    fillColor: surface,
    labelStyle: const TextStyle(color: muted),
    enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: const BorderSide(color: line)),
    focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: const BorderSide(color: accent)),
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
  ),
  snackBarTheme: SnackBarThemeData(
    behavior: SnackBarBehavior.floating,
    backgroundColor: raised,
    contentTextStyle: const TextStyle(fontFamily: 'Rubik', color: ink, fontSize: 14),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: line)),
  ),
  bottomSheetTheme: const BottomSheetThemeData(
    backgroundColor: surface,
    modalBackgroundColor: surface,
    surfaceTintColor: Colors.transparent,
    showDragHandle: true,
    dragHandleColor: line,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
  ),
  dialogTheme: DialogThemeData(backgroundColor: surface, surfaceTintColor: Colors.transparent, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24))),
  timePickerTheme: TimePickerThemeData(backgroundColor: surface, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24))),
  popupMenuTheme: const PopupMenuThemeData(color: raised, surfaceTintColor: Colors.transparent),
  badgeTheme: const BadgeThemeData(backgroundColor: warn, textColor: ground),
  progressIndicatorTheme: const ProgressIndicatorThemeData(color: accent),
  navigationRailTheme: NavigationRailThemeData(
    backgroundColor: ground,
    indicatorColor: accent.withValues(alpha: 0.16),
    selectedIconTheme: const IconThemeData(color: accent, size: 22),
    unselectedIconTheme: const IconThemeData(color: muted, size: 22),
    selectedLabelTextStyle: const TextStyle(fontFamily: 'Rubik', color: ink, fontSize: 12, fontWeight: FontWeight.w600),
    unselectedLabelTextStyle: const TextStyle(fontFamily: 'Rubik', color: muted, fontSize: 12),
    labelType: NavigationRailLabelType.all,
  ),
);

/// A bento tile: one flat surface colour inside a hairline rim.
class Tile extends StatelessWidget {
  const Tile({super.key, required this.child, this.onTap, this.onLongPress, this.padding = const EdgeInsets.all(16)});
  final Widget child;
  final VoidCallback? onTap, onLongPress;
  final EdgeInsets padding;

  static const radius = 20.0;

  @override
  Widget build(BuildContext context) => DecoratedBox(
        decoration: BoxDecoration(color: surface, borderRadius: BorderRadius.circular(radius), border: Border.all(color: line)),
        child: Material(
          type: MaterialType.transparency,
          child: InkWell(
            onTap: onTap,
            onLongPress: onLongPress,
            borderRadius: BorderRadius.circular(radius),
            child: Padding(padding: padding, child: child),
          ),
        ),
      );
}
