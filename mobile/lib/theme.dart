// Tokens: keep in step with DESIGN.md and web/app/globals.css
import 'package:flutter/material.dart';

const ground = Color(0xFF09090B);
const side = Color(0xFF0C0C0F);
const panel = Color(0xFF101014);
const raised = Color(0xFF1B1B22);
const line = Color(0xFF23232B);
const edge = Color(0xFF34343E);
const ink = Color(0xFFF4F4F6);
const muted = Color(0xFF9A9AA6);
const accent = Color(0xFF8B8CF6);
const warm = Color(0xFFF9A53F);
const ok = Color(0xFF4ADE80);
const okBg = Color(0xFF0F2A1B);
const bad = Color(0xFFFB8A8A);
const badBg = Color(0xFF2C1517);

final theme = ThemeData(
  brightness: Brightness.dark,
  scaffoldBackgroundColor: ground,
  colorScheme: const ColorScheme.dark(primary: ink, onPrimary: ground, surface: ground),
);
