import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import 'theme.dart';

/// A password field with an eye that shows what was typed. [decoration] is the field's own look.
class PasswordField extends StatefulWidget {
  const PasswordField({super.key, required this.controller, required this.decoration, this.autofillHints, this.onSubmitted});
  final TextEditingController controller;
  final InputDecoration decoration;
  final Iterable<String>? autofillHints;
  final ValueChanged<String>? onSubmitted;

  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  bool shown = false;

  @override
  Widget build(BuildContext context) => TextField(
    controller: widget.controller,
    obscureText: !shown,
    enableSuggestions: false,
    autocorrect: false,
    autofillHints: widget.autofillHints,
    onSubmitted: widget.onSubmitted,
    decoration: widget.decoration.copyWith(
      suffixIcon: IconButton(
        tooltip: shown ? 'Hide password' : 'Show password',
        onPressed: () => setState(() => shown = !shown),
        icon: Icon(shown ? LucideIcons.eyeOff : LucideIcons.eye, size: 18, color: muted),
      ),
    ),
  );
}
