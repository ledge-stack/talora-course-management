import 'dart:async';

import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:talora_mobile/theme/app_theme.dart';
import 'package:talora_mobile/services/api_client.dart';
import 'package:talora_mobile/services/firebase_setup.dart';
import 'package:talora_mobile/screens/login_screen.dart';
import 'package:talora_mobile/screens/verify_otp_screen.dart';
import 'package:intl_phone_field/intl_phone_field.dart';

class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _fullNameController = TextEditingController();
  final _studentNumberController = TextEditingController();
  final _registrationNumberController = TextEditingController();
  final _emailController = TextEditingController();
  final _schoolEmailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _phoneNumberController = TextEditingController();
  final _institutionIdController =
      TextEditingController(text: 'MAK'); // Default to MAK for now

  bool _acceptedTerms = false;
  bool _isLoading = false;
  bool _phoneConfirmed = false;
  DateTime? _phoneResendAt;
  String? _error;

  @override
  void dispose() {
    _fullNameController.dispose();
    _studentNumberController.dispose();
    _registrationNumberController.dispose();
    _emailController.dispose();
    _schoolEmailController.dispose();
    _passwordController.dispose();
    _phoneNumberController.dispose();
    _institutionIdController.dispose();
    super.dispose();
  }

  Future<void> _handleRegister() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });

    if (!_acceptedTerms) {
      setState(() {
        _error = 'You must accept the Terms and Conditions to register.';
        _isLoading = false;
      });
      return;
    }

    if (!FirebaseSetup.isConfigured) {
      setState(() {
        _error =
            'Phone verification is not configured for this app build. Contact your institution’s Talora administrator.';
        _isLoading = false;
      });
      return;
    }

    final email = _emailController.text.trim();
    final schoolEmail = _schoolEmailController.text.trim();
    if (_fullNameController.text.trim().isEmpty ||
        _studentNumberController.text.trim().isEmpty ||
        _registrationNumberController.text.trim().isEmpty ||
        email.isEmpty ||
        _passwordController.text.isEmpty ||
        _phoneNumberController.text.trim().isEmpty) {
      setState(() {
        _error =
            'Complete every required field, including both student IDs and your phone number.';
        _isLoading = false;
      });
      return;
    }
    if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email) ||
        (schoolEmail.isNotEmpty &&
            !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(schoolEmail))) {
      setState(() {
        _error = 'Enter a valid email address for each email field you use.';
        _isLoading = false;
      });
      return;
    }

    // Firebase restores a completed phone sign-in after an app restart. Reuse
    // it only when its number matches the form and its token can be refreshed.
    try {
      final verifiedUser = await FirebaseAuth.instance.authStateChanges().first;
      if (verifiedUser?.phoneNumber == _phoneNumberController.text) {
        await verifiedUser!.getIdToken(true);
        _phoneConfirmed = true;
        final error = await _signInWithCredentialAndRegister(null);
        if (error != null && mounted) setState(() => _error = error);
        return;
      }
    } catch (_) {
      _phoneConfirmed = false;
    }
    final waitSeconds = _phoneResendAt?.difference(DateTime.now()).inSeconds ?? 0;
    if (waitSeconds > 0) {
      setState(() {
        _error = 'Wait ${waitSeconds + 1}s before requesting another phone code.';
        _isLoading = false;
      });
      return;
    }
    _phoneConfirmed = false;

    try {
      await FirebaseAuth.instance.verifyPhoneNumber(
        phoneNumber: _phoneNumberController.text,
        verificationCompleted: (PhoneAuthCredential credential) async {
          final error = await _signInWithCredentialAndRegister(credential);
          if (error != null && mounted) setState(() => _error = error);
        },
        verificationFailed: (FirebaseAuthException e) {
          if (!mounted) return;
          setState(() {
            _error = _phoneSendError(e);
            _isLoading = false;
          });
        },
        codeSent: (String verificationId, int? resendToken) {
          if (!mounted) return;
          _phoneResendAt = DateTime.now().add(const Duration(seconds: 60));
          setState(() {
            _isLoading = false;
          });
          _showOtpDialog(verificationId, resendToken);
        },
        codeAutoRetrievalTimeout: (String verificationId) {},
      );
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Failed to initiate phone verification.';
        _isLoading = false;
      });
    }
  }

  String _phoneSendError(FirebaseAuthException error) => switch (error.code) {
        'invalid-phone-number' => 'Check the phone number, including its country code, and try again.',
        'too-many-requests' || 'quota-exceeded' => 'Phone verification is temporarily limited. Wait before trying again, or contact your institution administrator.',
        'invalid-app-credential' || 'operation-not-allowed' => 'Phone verification is unavailable for this app. Contact your institution administrator.',
        _ => 'We could not send a phone code. Check your connection and number, then try again.',
      };

  void _showOtpDialog(String verificationId, int? resendToken) {
    final codeController = TextEditingController();
    bool isVerifying = false;
    String? dialogError;
    String? dialogNotice;
    String activeVerificationId = verificationId;
    int? activeResendToken = resendToken;
    DateTime resendAt = _phoneResendAt ?? DateTime.now().add(const Duration(seconds: 60));
    Timer? countdown;
    showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(builder: (dialogContext, setDialogState) {
        countdown ??= Timer.periodic(const Duration(seconds: 1), (timer) {
          if (!dialogContext.mounted) { timer.cancel(); return; }
          setDialogState(() {});
        });
        final secondsRemaining = resendAt.difference(DateTime.now()).inSeconds + 1;
        return AlertDialog(
          title: const Text('Enter SMS Code'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: codeController,
                keyboardType: TextInputType.number,
                maxLength: 6,
                autofillHints: const [AutofillHints.oneTimeCode],
                onChanged: (_) => setDialogState(() {}),
                decoration: const InputDecoration(labelText: '6-digit code'),
              ),
              if (dialogNotice != null) ...[
                const SizedBox(height: 12),
                Text(dialogNotice!, style: const TextStyle(color: AppTheme.textSecondary)),
              ],
              if (dialogError != null) ...[
                const SizedBox(height: 12),
                Text(dialogError!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ],
              if (isVerifying)
                const Padding(
                  padding: EdgeInsets.only(top: 16.0),
                  child: CircularProgressIndicator(),
                ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: isVerifying || secondsRemaining > 0 || _phoneConfirmed ? null : () async {
                setDialogState(() { isVerifying = true; dialogError = null; dialogNotice = null; });
                try {
                  await FirebaseAuth.instance.verifyPhoneNumber(
                    phoneNumber: _phoneNumberController.text,
                    forceResendingToken: activeResendToken,
                    verificationCompleted: (credential) async {
                      final error = await _signInWithCredentialAndRegister(credential);
                      if (dialogContext.mounted && error != null) {
                        setDialogState(() { isVerifying = false; dialogError = error; });
                      }
                    },
                    verificationFailed: (error) {
                      if (!dialogContext.mounted) return;
                      setDialogState(() { isVerifying = false; dialogError = _phoneSendError(error); });
                    },
                    codeSent: (newId, newToken) {
                      if (!dialogContext.mounted) return;
                      setDialogState(() {
                        activeVerificationId = newId;
                        activeResendToken = newToken;
                        codeController.clear();
                        resendAt = DateTime.now().add(const Duration(seconds: 60));
                        _phoneResendAt = resendAt;
                        isVerifying = false;
                        dialogNotice = 'A new phone code was sent.';
                      });
                    },
                    codeAutoRetrievalTimeout: (newId) => activeVerificationId = newId,
                  );
                } catch (_) {
                  if (!dialogContext.mounted) return;
                  setDialogState(() {
                    isVerifying = false;
                    dialogError = 'We could not request another phone code. Try again later.';
                  });
                }
              },
              child: Text(secondsRemaining > 0 ? 'Resend in ${secondsRemaining}s' : 'Resend code'),
            ),
            TextButton(
              onPressed: isVerifying ? null : () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            TextButton(
              onPressed: isVerifying || (!_phoneConfirmed && codeController.text.length != 6)
                  ? null
                  : () async {
                      setDialogState(() { isVerifying = true; dialogError = null; });
                      final credential = _phoneConfirmed ? null : PhoneAuthProvider.credential(
                        verificationId: activeVerificationId,
                        smsCode: codeController.text,
                      );
                      final error = await _signInWithCredentialAndRegister(credential);
                      if (!dialogContext.mounted || error == null) return;
                      setDialogState(() { isVerifying = false; dialogError = error; });
                    },
              child: Text(_phoneConfirmed ? 'Retry registration' : 'Verify & Register'),
            ),
          ],
        );
      }),
    ).whenComplete(() { countdown?.cancel(); codeController.dispose(); });
  }

  Future<String?> _signInWithCredentialAndRegister(
      PhoneAuthCredential? credential) async {
    try {
      final user = credential == null
          ? FirebaseAuth.instance.currentUser
          : (await FirebaseAuth.instance.signInWithCredential(credential)).user;
      if (user?.phoneNumber != _phoneNumberController.text) {
        _phoneConfirmed = false;
        if (mounted) setState(() => _isLoading = false);
        return 'Phone verification expired. Request a new code.';
      }
      _phoneConfirmed = true;
      final idToken = await user?.getIdToken();

      if (idToken == null) {
        _phoneConfirmed = false;
        if (mounted) setState(() => _isLoading = false);
        return 'Phone verification expired. Request a new code.';
      }

      final result = await ApiClient.register({
        'fullName': _fullNameController.text,
        'studentNumber': _studentNumberController.text,
        'registrationNumber': _registrationNumberController.text,
        'email': _emailController.text,
        if (_schoolEmailController.text.trim().isNotEmpty)
          'schoolEmail': _schoolEmailController.text.trim(),
        'phoneNumber': _phoneNumberController.text,
        'password': _passwordController.text,
        'institutionId': _institutionIdController.text,
        'acceptedTerms': _acceptedTerms,
        'firebaseIdToken': idToken,
      });

      if (!mounted) return null;

      final requiresVerification =
          result is Map && result['requiresVerification'] == true;
      final deliveryFailed =
          result is Map && result['verificationEmailSent'] == false;
      Navigator.of(context).pushAndRemoveUntil(
        MaterialPageRoute(
          builder: (context) => requiresVerification
              ? VerifyOtpScreen(email: _emailController.text.trim(), deliveryFailed: deliveryFailed)
              : const LoginScreen(),
        ),
        (_) => false,
      );
      return null;
    } on ApiException catch (e) {
      if (mounted) setState(() => _isLoading = false);
      return e.statusCode == 400
          ? 'Check your details. If this account already exists, sign in to continue verification.'
          : 'We could not finish creating your account. Retry below; your phone is already verified.';
    } on FirebaseAuthException catch (e) {
      if (mounted) setState(() => _isLoading = false);
      return e.code == 'invalid-verification-code'
          ? 'The phone code is invalid. Check it and try again.'
          : 'Phone verification failed. Request another code.';
    } catch (_) {
      if (mounted) setState(() => _isLoading = false);
      return _phoneConfirmed
          ? 'We could not finish creating your account. Retry below; your phone is already verified.'
          : 'Phone verification failed. Request another code.';
    }
  }

  void _showTermsDialog() {
    showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Terms and Conditions'),
        content: const SingleChildScrollView(
          child: Text(
            '1. Introduction\nWelcome to Talora. By accessing or using our platform, you agree to be bound by these Terms and Conditions.\n\n'
            '2. Data Usage and Privacy\nTalora uses your phone number and email address for account security and class coordination. If you lead a group, your verified phone number may be shown to students considering joining that group in the same course offering. Other students’ phone numbers are kept private. Your school webmail confirms access to that mailbox only; it does not verify your student or registration number.\n\n'
            '3. Academic Integrity\nYou agree that all assignments and work submitted through Talora are your own original work. Plagiarism, cheating, or the unauthorized sharing of copyrighted academic materials is strictly prohibited.\n\n'
            '4. Account Security\nYou are responsible for maintaining the confidentiality of your account credentials. You must not share your password or allow others to access your account.\n\n'
            '5. Acceptable Use\nYou agree to use this platform only for academic purposes related to your enrolled courses. Harassment, spam, abusive language, and the sharing of malicious content are strictly prohibited.\n\n'
            '6. Content Moderation & Right to Remove\nPlatform Administrators and Class Representatives reserve the right to moderate, remove, or modify any content, disband groups, or suspend user accounts if they determine a violation of these terms has occurred.\n\n'
            '7. Data Retention & Service Availability\nTalora reserves the right to archive or permanently delete course data after a semester concludes. Talora is provided "as is", and we do not guarantee uninterrupted access or uptime of the platform.\n\n'
            '8. Limitation of Liability\nWe are not responsible for any disputes arising between students, loss of assignment data, missed deadlines, or academic penalties resulting from the use or inability to use the platform.',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Stack(
        children: [
          Positioned(
            top: -100,
            left: -50,
            child: Container(
              width: 300,
              height: 300,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: AppTheme.primaryColor.withValues(alpha: 0.15),
                boxShadow: [
                  BoxShadow(
                      color: AppTheme.primaryColor.withValues(alpha: 0.15),
                      blurRadius: 100,
                      spreadRadius: 50),
                ],
              ),
            ),
          ),
          SafeArea(
            child: Column(
              children: [
                Align(
                  alignment: Alignment.topLeft,
                  child: IconButton(
                    icon: const Icon(Icons.arrow_back),
                    onPressed: () => Navigator.pop(context),
                  ),
                ),
                Expanded(
                  child: Center(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 24.0, vertical: 8.0),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Text(
                            'Create Account',
                            style: TextStyle(
                              fontSize: 28,
                              fontWeight: FontWeight.w700,
                              color: AppTheme.textPrimary,
                              fontFamily: 'Outfit',
                            ),
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: 8),
                          const Text(
                            'Join Talora to coordinate your classes',
                            style: TextStyle(
                              fontSize: 16,
                              color: AppTheme.textSecondary,
                            ),
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: 32),
                          TextField(
                            controller: _fullNameController,
                            decoration: const InputDecoration(
                              labelText: 'Full Name',
                              prefixIcon: Icon(Icons.person),
                            ),
                            enabled: !_isLoading,
                          ),
                          const SizedBox(height: 16),
                          TextField(
                            controller: _studentNumberController,
                            decoration: const InputDecoration(
                              labelText: 'Student Number',
                              prefixIcon: Icon(Icons.badge),
                              helperText: 'Required for your course roster.',
                            ),
                            textInputAction: TextInputAction.next,
                            autocorrect: false,
                            enabled: !_isLoading,
                          ),
                          const SizedBox(height: 16),
                          TextField(
                            controller: _registrationNumberController,
                            decoration: const InputDecoration(
                              labelText: 'Registration Number',
                              prefixIcon: Icon(Icons.assignment_ind_outlined),
                              helperText: 'Required for your course roster.',
                            ),
                            textInputAction: TextInputAction.next,
                            autocorrect: false,
                            enabled: !_isLoading,
                          ),
                          const SizedBox(height: 16),
                          TextField(
                            controller: _emailController,
                            decoration: const InputDecoration(
                              labelText: 'Account Email',
                              prefixIcon: Icon(Icons.email),
                              helperText:
                                  'Use a personal or school email to sign in.',
                            ),
                            keyboardType: TextInputType.emailAddress,
                            textInputAction: TextInputAction.next,
                            autocorrect: false,
                            enabled: !_isLoading,
                          ),
                          const SizedBox(height: 16),
                          TextField(
                            controller: _schoolEmailController,
                            decoration: const InputDecoration(
                              labelText: 'School Webmail (optional)',
                              prefixIcon: Icon(Icons.school_outlined),
                              helperText:
                                  'Verify this separately to unlock private class, group, and assignment details.',
                            ),
                            keyboardType: TextInputType.emailAddress,
                            textInputAction: TextInputAction.next,
                            autocorrect: false,
                            enabled: !_isLoading,
                          ),
                          const SizedBox(height: 16),
                          IntlPhoneField(
                            decoration: const InputDecoration(
                              labelText: 'Phone Number',
                            ),
                            initialCountryCode: 'UG',
                            onChanged: (phone) {
                              _phoneNumberController.text =
                                  phone.completeNumber;
                            },
                            enabled: !_isLoading,
                          ),
                          const SizedBox(height: 16),
                          TextField(
                            controller: _passwordController,
                            decoration: const InputDecoration(
                              labelText: 'Password',
                              prefixIcon: Icon(Icons.lock),
                            ),
                            obscureText: true,
                            enabled: !_isLoading,
                          ),
                          const SizedBox(height: 16),
                          CheckboxListTile(
                            title: GestureDetector(
                              onTap: _showTermsDialog,
                              child: const Text.rich(
                                TextSpan(
                                  text: 'I agree to the ',
                                  style: TextStyle(
                                      fontSize: 14,
                                      color: AppTheme.textSecondary),
                                  children: [
                                    TextSpan(
                                      text: 'Terms and Conditions',
                                      style: TextStyle(
                                          color: AppTheme.primaryColor,
                                          decoration: TextDecoration.underline),
                                    ),
                                    TextSpan(
                                      text:
                                          ' regarding data usage for academic coordination.',
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            value: _acceptedTerms,
                            onChanged: _isLoading
                                ? null
                                : (value) {
                                    setState(() {
                                      _acceptedTerms = value ?? false;
                                    });
                                  },
                            controlAffinity: ListTileControlAffinity.leading,
                            contentPadding: EdgeInsets.zero,
                            activeColor: AppTheme.primaryColor,
                          ),
                          const SizedBox(height: 24),
                          if (_error != null) ...[
                            Text(
                              _error!,
                              style: const TextStyle(
                                  color: AppTheme.danger, fontSize: 14),
                              textAlign: TextAlign.center,
                            ),
                            const SizedBox(height: 16),
                          ],
                          ElevatedButton(
                            onPressed: _isLoading ? null : _handleRegister,
                            style: ElevatedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(vertical: 16),
                            ),
                            child: _isLoading
                                ? const SizedBox(
                                    width: 20,
                                    height: 20,
                                    child: CircularProgressIndicator(
                                        color: Colors.white, strokeWidth: 2))
                                : Text(_phoneConfirmed ? 'Continue with verified phone' : 'Register'),
                          ),
                          const SizedBox(height: 24),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Text(
                                'Already have an account? ',
                                style: TextStyle(color: AppTheme.textSecondary),
                              ),
                              TextButton(
                                onPressed: () {
                                  Navigator.pushReplacement(
                                    context,
                                    MaterialPageRoute(
                                        builder: (context) =>
                                            const LoginScreen()),
                                  );
                                },
                                child: const Text('Sign in'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
