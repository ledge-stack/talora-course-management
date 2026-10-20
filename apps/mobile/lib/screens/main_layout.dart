import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:talora_mobile/screens/home_screen.dart';
import 'package:talora_mobile/screens/timetable_screen.dart';
import 'package:talora_mobile/screens/groups_screen.dart';
import 'package:talora_mobile/screens/login_screen.dart';
import 'package:talora_mobile/screens/offerings_screen.dart';
import 'package:talora_mobile/screens/coursework_screen.dart';
import 'package:talora_mobile/screens/school_email_verification_screen.dart';
import 'package:talora_mobile/services/api_client.dart';
import 'package:talora_mobile/theme/app_theme.dart';

class MainLayout extends StatefulWidget {
  const MainLayout({super.key});

  @override
  State<MainLayout> createState() => _MainLayoutState();
}

class _MainLayoutState extends State<MainLayout> {
  int _currentIndex = 0;
  bool _handlingSessionExpiry = false;
  List<dynamic> _offerings = [];
  String? _activeOfferingId;
  String? _offeringsError;

  @override
  void initState() {
    super.initState();
    ApiClient.onSessionExpired = _handleSessionExpired;
    _loadOfferings();
  }

  @override
  void dispose() {
    ApiClient.onSessionExpired = null;
    super.dispose();
  }

  Future<void> _handleSessionExpired() async {
    if (_handlingSessionExpiry || !mounted) return;
    _handlingSessionExpiry = true;
    await ApiClient.clearActiveOfferingId();
    if (!mounted) return;
    Navigator.of(context).pushAndRemoveUntil(
      MaterialPageRoute(builder: (_) => const LoginScreen()),
      (route) => false,
    );
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
          content: Text('Your session expired. Sign in again to continue.')),
    );
  }

  Future<void> _loadOfferings() async {
    if (mounted) setState(() => _offeringsError = null);
    try {
      final response = await ApiClient.get('/offerings');
      if (response['data'] != null) {
        final List<dynamic> offerings = response['data'];
        final storedActive = await ApiClient.getActiveOfferingId();
        final active = storedActive != null &&
                offerings.any((o) => o['id'] == storedActive)
            ? storedActive
            : offerings.isNotEmpty
                ? offerings[0]['id'] as String?
                : null;
        if (active == null) {
          await ApiClient.clearActiveOfferingId();
        } else if (storedActive != active) {
          await ApiClient.setActiveOfferingId(active);
        }
        if (!mounted) return;
        setState(() {
          _offerings = offerings;
          _activeOfferingId = active;
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() =>
          _offeringsError = 'Course selection is temporarily unavailable.');
    }
  }

  String get _title => switch (_currentIndex) {
        0 => 'Talora Dashboard',
        1 => 'Course offerings',
        2 => 'Timetable',
        3 => 'Course groups',
        _ => 'Course updates',
      };

  Future<void> _selectOffering(String? offeringId) async {
    if (offeringId == null || offeringId.isEmpty) {
      await ApiClient.clearActiveOfferingId();
      if (!mounted) return;
      setState(() => _activeOfferingId = null);
    } else {
      await ApiClient.setActiveOfferingId(offeringId);
      if (!mounted) return;
      setState(() => _activeOfferingId = offeringId);
    }
    await _loadOfferings();
  }

  Future<void> _handleLogout() async {
    final bool? confirm = await showDialog<bool>(
      context: context,
      builder: (BuildContext context) {
        return AlertDialog(
          title: const Text('Logout'),
          content: const Text('Are you sure you want to log out?'),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(context).pop(false),
              child: const Text('Cancel'),
            ),
            TextButton(
              onPressed: () => Navigator.of(context).pop(true),
              child: const Text('Logout',
                  style: TextStyle(color: AppTheme.danger)),
            ),
          ],
        );
      },
    );

    if (confirm == true) {
      var serverSessionRevoked = false;
      try {
        serverSessionRevoked = await ApiClient.logout();
      } catch (_) {
        // Local credentials are still cleared; the feedback below tells the
        // student the server could not confirm remote revocation.
        await ApiClient.clearToken();
      }
      try {
        await FirebaseAuth.instance.signOut();
      } catch (_) {
        // Firebase may be absent in local or preview builds; the Talora session
        // is still cleared below and the student can sign in again.
      }
      await ApiClient.clearActiveOfferingId();
      if (!mounted) return;
      Navigator.pushReplacement(
        context,
        MaterialPageRoute(builder: (context) => const LoginScreen()),
      );
      if (!serverSessionRevoked) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
                'Signed out on this device. Server revocation could not be confirmed; the session expires automatically.'),
          ),
        );
      }
    }
  }

  void _verifySchoolEmail() {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const SchoolEmailVerificationScreen()),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(_title,
                style: const TextStyle(
                    fontSize: 14, fontWeight: FontWeight.normal)),
            if (_offeringsError != null)
              Text(_offeringsError!,
                  style:
                      const TextStyle(fontSize: 11, color: AppTheme.warning)),
            if (_offerings.isNotEmpty)
              DropdownButtonHideUnderline(
                child: DropdownButton<String>(
                  value: _activeOfferingId,
                  isDense: true,
                  iconEnabledColor: Colors.white,
                  dropdownColor: AppTheme.surfaceColor,
                  style: const TextStyle(
                      color: Colors.white,
                      fontSize: 16,
                      fontWeight: FontWeight.bold),
                  onChanged: (String? newValue) async {
                    if (newValue != null && newValue != _activeOfferingId) {
                      await _selectOffering(newValue);
                    }
                  },
                  items:
                      _offerings.map<DropdownMenuItem<String>>((dynamic value) {
                    return DropdownMenuItem<String>(
                      value: value['id'],
                      child: Text(
                          '${value['unit']['code']} · ${value['class']['name']}'),
                    );
                  }).toList(),
                ),
              ),
          ],
        ),
        elevation: 2,
        actions: [
          IconButton(
            icon: const Icon(Icons.logout),
            tooltip: 'Logout',
            onPressed: _handleLogout,
          ),
        ],
      ),
      body: switch (_currentIndex) {
        0 => HomeScreen(onVerifySchoolEmail: _verifySchoolEmail),
        1 => OfferingsScreen(onSelectOffering: _selectOffering),
        2 => TimetableScreen(key: ValueKey(_activeOfferingId)),
        3 => GroupsScreen(
            key: ValueKey(_activeOfferingId), offeringId: _activeOfferingId),
        _ => CourseworkScreen(
            key: ValueKey(_activeOfferingId), offeringId: _activeOfferingId),
      },
      bottomNavigationBar: NavigationBar(
        selectedIndex: _currentIndex,
        onDestinationSelected: (int index) {
          setState(() {
            _currentIndex = index;
          });
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            selectedIcon: Icon(Icons.dashboard),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.menu_book_outlined),
            selectedIcon: Icon(Icons.menu_book),
            label: 'Courses',
          ),
          NavigationDestination(
            icon: Icon(Icons.calendar_month_outlined),
            selectedIcon: Icon(Icons.calendar_month),
            label: 'Timetable',
          ),
          NavigationDestination(
            icon: Icon(Icons.group_outlined),
            selectedIcon: Icon(Icons.group),
            label: 'Groups',
          ),
          NavigationDestination(
            icon: Icon(Icons.campaign_outlined),
            selectedIcon: Icon(Icons.campaign),
            label: 'Updates',
          ),
        ],
      ),
    );
  }
}
