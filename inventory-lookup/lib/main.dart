import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

const supabaseUrl = 'https://sdsynzsflubdxnelgthh.supabase.co';
// Publishable (anon) key: safe to ship in an app. Access is enforced by RLS + your login.
const anonKey = 'sb_publishable_F5kuTbAAFbn6hbCGBrv7LQ_yhKicdkX';

class AuthExpired implements Exception {}

class Api {
  static const _s = FlutterSecureStorage();
  static String? _access, _refresh;

  static Future<bool> restore() async {
    _access = await _s.read(key: 'access');
    _refresh = await _s.read(key: 'refresh');
    return _refresh != null;
  }

  static Future<void> _save(Map j) async {
    _access = j['access_token'];
    _refresh = j['refresh_token'];
    await _s.write(key: 'access', value: _access);
    await _s.write(key: 'refresh', value: _refresh);
  }

  static Future<void> logout() async {
    _access = _refresh = null;
    await _s.deleteAll();
  }

  // Same login as the main app: the staff-login Edge Function (username + PIN).
  static Future<void> login(String username, String pin) async {
    final r = await http.post(
      Uri.parse('$supabaseUrl/functions/v1/staff-login'),
      headers: {'Content-Type': 'application/json', 'apikey': anonKey, 'Authorization': 'Bearer $anonKey'},
      body: jsonEncode({'username': username.trim().toLowerCase(), 'pin': pin}),
    );
    final j = jsonDecode(r.body);
    if (r.statusCode != 200) throw (j is Map && j['message'] != null) ? j['message'] : 'Login failed';
    await _save(j);
  }

  static Future<bool> _refreshSession() async {
    if (_refresh == null) return false;
    final r = await http.post(
      Uri.parse('$supabaseUrl/auth/v1/token?grant_type=refresh_token'),
      headers: {'Content-Type': 'application/json', 'apikey': anonKey},
      body: jsonEncode({'refresh_token': _refresh}),
    );
    if (r.statusCode != 200) return false;
    await _save(jsonDecode(r.body));
    return true;
  }

  static Future<dynamic> _rest(String method, String path, [Object? body]) async {
    for (var attempt = 0; attempt < 2; attempt++) {
      final h = {'apikey': anonKey, 'Authorization': 'Bearer $_access', 'Content-Type': 'application/json'};
      final u = Uri.parse('$supabaseUrl/rest/v1/$path');
      final r = method == 'POST' ? await http.post(u, headers: h, body: jsonEncode(body)) : await http.get(u, headers: h);
      if (r.statusCode == 401 && attempt == 0 && await _refreshSession()) continue;
      if (r.statusCode == 401) { await logout(); throw AuthExpired(); }
      if (r.statusCode == 403 || r.statusCode == 400 && r.body.contains('42501')) throw 'You do not have inventory access.';
      if (r.statusCode >= 400) throw 'Error ${r.statusCode}';
      return jsonDecode(r.body);
    }
  }

  static Future<List<Map>> search(String q) async {
    final r = await _rest('POST', 'rpc/inventory_search', {'p_text': q, 'p_limit': 40, 'p_offset': 0});
    return (r as List).cast<Map>();
  }

  static Future<Map?> detail(String code) async {
    final r = await _rest('GET', 'inventory_products?code=eq.${Uri.encodeComponent(code)}&select=*&limit=1');
    return (r as List).isEmpty ? null : r.first as Map;
  }
}

void main() => runApp(const App());

class App extends StatefulWidget {
  const App({super.key});
  @override
  State<App> createState() => _AppState();
}

class _AppState extends State<App> {
  bool? _signedIn;
  @override
  void initState() {
    super.initState();
    Api.restore().then((v) => setState(() => _signedIn = v));
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Dua Inventory',
        theme: ThemeData(colorSchemeSeed: Colors.teal, useMaterial3: true),
        darkTheme: ThemeData(colorSchemeSeed: Colors.teal, brightness: Brightness.dark, useMaterial3: true),
        home: _signedIn == null
            ? const Scaffold(body: Center(child: CircularProgressIndicator()))
            : _signedIn!
                ? SearchPage(onLogout: () => setState(() => _signedIn = false))
                : LoginPage(onDone: () => setState(() => _signedIn = true)),
      );
}

class LoginPage extends StatefulWidget {
  final VoidCallback onDone;
  const LoginPage({super.key, required this.onDone});
  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final _u = TextEditingController(), _p = TextEditingController();
  bool _busy = false;
  String? _err;

  Future<void> _go() async {
    setState(() { _busy = true; _err = null; });
    try {
      await Api.login(_u.text, _p.text);
      widget.onDone();
    } catch (e) {
      setState(() => _err = '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(28),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 380),
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.medication_outlined, size: 56),
                  const SizedBox(height: 8),
                  Text('Dua Inventory', style: Theme.of(context).textTheme.headlineSmall),
                  const SizedBox(height: 28),
                  TextField(controller: _u, autocorrect: false, decoration: const InputDecoration(labelText: 'Username', border: OutlineInputBorder())),
                  const SizedBox(height: 14),
                  TextField(
                    controller: _p, obscureText: true, keyboardType: TextInputType.number, maxLength: 6,
                    onSubmitted: (_) => _go(),
                    decoration: const InputDecoration(labelText: 'PIN', border: OutlineInputBorder()),
                  ),
                  if (_err != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(_err!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
                  SizedBox(width: double.infinity, child: FilledButton(onPressed: _busy ? null : _go, child: Text(_busy ? 'Signing in…' : 'Sign in'))),
                ]),
              ),
            ),
          ),
        ),
      );
}

String n(dynamic v) {
  final d = num.tryParse('$v');
  if (d == null) return '$v';
  return d == d.roundToDouble() ? d.toInt().toString() : d.toStringAsFixed(2);
}

class SearchPage extends StatefulWidget {
  final VoidCallback onLogout;
  const SearchPage({super.key, required this.onLogout});
  @override
  State<SearchPage> createState() => _SearchPageState();
}

class _SearchPageState extends State<SearchPage> {
  final _q = TextEditingController();
  Timer? _t;
  List<Map> _rows = [];
  bool _busy = false;
  String? _err;

  void _changed(String v) {
    _t?.cancel();
    if (v.trim().isEmpty) { setState(() { _rows = []; _err = null; }); return; }
    _t = Timer(const Duration(milliseconds: 350), () => _run(v));
  }

  Future<void> _run(String v) async {
    setState(() { _busy = true; _err = null; });
    try {
      final r = await Api.search(v);
      if (mounted && _q.text == v) setState(() => _rows = r);
    } on AuthExpired {
      widget.onLogout();
    } catch (e) {
      if (mounted) setState(() => _err = '$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          title: const Text('Inventory'),
          actions: [IconButton(icon: const Icon(Icons.logout), tooltip: 'Sign out', onPressed: () async { await Api.logout(); widget.onLogout(); })],
        ),
        body: Column(children: [
          Padding(
            padding: const EdgeInsets.all(12),
            child: TextField(
              controller: _q, autofocus: true, onChanged: _changed, textInputAction: TextInputAction.search,
              decoration: InputDecoration(
                hintText: 'Search name, generic, company, code…', prefixIcon: const Icon(Icons.search), border: const OutlineInputBorder(),
                suffixIcon: _q.text.isEmpty ? null : IconButton(icon: const Icon(Icons.clear), onPressed: () { _q.clear(); _changed(''); }),
              ),
            ),
          ),
          if (_busy) const LinearProgressIndicator(),
          if (_err != null) Padding(padding: const EdgeInsets.all(12), child: Text(_err!)),
          Expanded(
            child: _rows.isEmpty
                ? Center(child: Text(_q.text.isEmpty ? 'Type to search' : (_busy ? '' : 'No results')))
                : ListView.separated(
                    itemCount: _rows.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (_, i) {
                      final r = _rows[i];
                      return ListTile(
                        title: Text('${r['name']}'),
                        subtitle: Text('${r['generic']} · ${r['company']}', maxLines: 1, overflow: TextOverflow.ellipsis),
                        trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                          Text('Qty ${n(r['qty'])}', style: const TextStyle(fontWeight: FontWeight.w600)),
                          Text('Rs ${n(r['price'])}'),
                        ]),
                        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => DetailPage(code: '${r['code']}', title: '${r['name']}'))),
                      );
                    },
                  ),
          ),
        ]),
      );
}

class DetailPage extends StatelessWidget {
  final String code, title;
  const DetailPage({super.key, required this.code, required this.title});

  static const _fields = <List<String>>[
    ['Code', 'code'], ['Generic', 'generic'], ['Company', 'company'], ['Supplier', 'supplier'],
    ['Stock (qty)', 'qty'], ['Price', 'price'], ['Pack size / conversion', 'conversion_factor'],
    ['Tax %', 'tax_percent'], ['Last received', 'last_receive_date'], ['Last sold', 'last_sale_date'],
    ['Net sold today', 'net_qty_today'], ['Net sold 30 days', 'net_qty_30_days'],
    ['Net sold 60 days', 'net_qty_60_days'], ['Net sold 90 days', 'net_qty_90_days'],
  ];

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(title, overflow: TextOverflow.ellipsis)),
        body: FutureBuilder<Map?>(
          future: Api.detail(code),
          builder: (c, s) {
            if (s.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
            if (s.hasError) return Center(child: Text('${s.error}'));
            final d = s.data;
            if (d == null) return const Center(child: Text('Not found'));
            return ListView(children: [
              for (final f in _fields)
                if (d[f[1]] != null && '${d[f[1]]}'.isNotEmpty)
                  ListTile(dense: true, title: Text(f[0], style: Theme.of(c).textTheme.labelMedium), subtitle: Text(f[1].startsWith('last_') ? '${d[f[1]]}' : n(d[f[1]]) == '${d[f[1]]}' ? '${d[f[1]]}' : n(d[f[1]]), style: Theme.of(c).textTheme.titleMedium)),
            ]);
          },
        ),
      );
}
