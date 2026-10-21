import 'package:flutter/material.dart';
import 'package:talora_mobile/screens/main_layout.dart';
import 'package:talora_mobile/services/api_client.dart';

class SchoolEmailVerificationScreen extends StatefulWidget {
  const SchoolEmailVerificationScreen({super.key});

  @override
  State<SchoolEmailVerificationScreen> createState() =>
      _SchoolEmailVerificationScreenState();
}

class _SchoolEmailVerificationScreenState
    extends State<SchoolEmailVerificationScreen> {
  final _email = TextEditingController();
  final _code = TextEditingController();
  bool _codeSent = false;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _sendCode() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ApiClient.post('/auth/school-email', {
        'schoolEmail': _email.text.trim(),
      });
      if (!mounted) return;
      setState(() => _codeSent = true);
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() => _error = error.statusCode == 400
          ? 'Use your institution’s school webmail address.'
          : 'We couldn’t send a code. Check the address and try again.');
    } catch (_) {
      if (!mounted) return;
      setState(() => _error = 'We couldn’t send a code. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verify() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ApiClient.post(
          '/auth/verify-school-email', {'otp': _code.text.trim()});
      if (!mounted) return;
      Navigator.of(context).pushAndRemoveUntil(
        MaterialPageRoute(builder: (_) => const MainLayout()),
        (_) => false,
      );
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() => _error = error.statusCode == 400
          ? 'That code is invalid or expired. Request a new one.'
          : 'We couldn’t verify the code. Try again.');
    } catch (_) {
      if (!mounted) return;
      setState(() => _error = 'We couldn’t verify the code. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Verify school webmail')),
        body: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const Icon(Icons.mark_email_read_outlined, size: 52),
            const SizedBox(height: 16),
            const Text(
              'Confirm access to your school mailbox',
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 10),
            const Text(
              'We’ll send a one-time code to your institution webmail. This confirms mailbox access only; it does not verify your student or registration number.',
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 24),
            TextField(
              controller: _email,
              keyboardType: TextInputType.emailAddress,
              autocorrect: false,
              decoration: const InputDecoration(
                labelText: 'School webmail',
                hintText: 'name@students.mak.ac.ug',
              ),
            ),
            if (_codeSent) ...[
              const SizedBox(height: 12),
              TextField(
                controller: _code,
                keyboardType: TextInputType.number,
                maxLength: 6,
                decoration: const InputDecoration(labelText: '6-digit code'),
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: 8),
              Text(_error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ],
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _busy
                  ? null
                  : _codeSent
                      ? _verify
                      : _sendCode,
              child: _busy
                  ? const SizedBox.square(
                      dimension: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : Text(_codeSent ? 'Verify school email' : 'Send code'),
            ),
            TextButton(
              onPressed: _busy
                  ? null
                  : () => Navigator.of(context).pushAndRemoveUntil(
                        MaterialPageRoute(builder: (_) => const MainLayout()),
                        (_) => false,
                      ),
              child: const Text('Do this later'),
            ),
          ],
        ),
      );
}
