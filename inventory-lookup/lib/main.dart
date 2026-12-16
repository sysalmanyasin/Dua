import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

const supabaseUrl = 'https://sdsynzsflubdxnelgthh.supabase.co';
// Publishable (anon) key: safe to ship in an app. Access is enforced by RLS + your login.
const anonKey = 'sb_publishable_F5kuTbAAFbn6hbCGBrv7LQ_yhKicdkX';

class AuthExpired implements Exception {}

/// An error that is safe to show to staff: plain words, no host names, no raw server text.
class ApiError implements Exception {
  final String message;
  const ApiError(this.message);
  @override
  String toString() => message;
}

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
    http.Response r;
    try {
      r = await http.post(
        Uri.parse('$supabaseUrl/functions/v1/staff-login'),
        headers: {'Content-Type': 'application/json', 'apikey': anonKey, 'Authorization': 'Bearer $anonKey'},
        body: jsonEncode({'username': username.trim().toLowerCase(), 'pin': pin}),
      );
    } catch (_) {
      throw const ApiError('No internet connection. Check your connection and try again.');
    }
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
      http.Response r;
      try {
        r = method == 'POST' ? await http.post(u, headers: h, body: jsonEncode(body)) : await http.get(u, headers: h);
      } catch (_) {
        throw const ApiError('No internet connection. Check your connection and try again.');
      }
      if (r.statusCode == 401 && attempt == 0 && await _refreshSession()) continue;
      if (r.statusCode == 401) { await logout(); throw AuthExpired(); }
      if (r.statusCode == 403) throw const ApiError('Your login does not allow this, or it has been switched off. Ask the owner.');
      if (r.statusCode >= 400) throw ApiError('Something went wrong (code ${r.statusCode}). Try again in a moment.');
      return jsonDecode(r.body);
    }
  }

  static Future<List<Map>> search(String q) async {
    final r = await _rest('POST', 'rpc/inventory_search', {'p_text': q, 'p_limit': 40, 'p_offset': 0});
    return (r as List).cast<Map>();
  }

  static Future<Map?> detail(String code) async {
    final r = await _rest('POST', 'rpc/inventory_product_detail', {'p_code': code});
    return r is Map ? r : null;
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
      if (mounted) setState(() { _err = '$e'; _rows = []; });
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
          if (_err != null) Padding(padding: const EdgeInsets.all(12), child: Text(_err!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
          Expanded(
            child: _rows.isEmpty
                ? Center(child: Text(_q.text.isEmpty ? 'Type to search' : (_busy || _err != null ? '' : 'No results')))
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

  static const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  String _date(dynamic v) {
    final d = DateTime.tryParse('$v');
    return d == null ? '-' : '${d.day} ${_months[d.month - 1]} ${d.year}';
  }

  String _money(dynamic v) {
    final d = num.tryParse('$v');
    if (d == null) return '-';
    final s = d.round().toString();
    return s.replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (m) => ',');
  }

  Widget _row(BuildContext c, String k, String v) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(flex: 4, child: Text(k, style: Theme.of(c).textTheme.bodyMedium?.copyWith(color: Theme.of(c).colorScheme.onSurfaceVariant))),
          Expanded(flex: 6, child: Text(v, textAlign: TextAlign.end, style: Theme.of(c).textTheme.bodyMedium)),
        ]),
      );

  Widget _big(BuildContext c, String label, String value, {String? sub}) {
    final t = Theme.of(c).textTheme;
    return Expanded(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: t.labelMedium?.copyWith(color: Theme.of(c).colorScheme.onSurfaceVariant)),
        const SizedBox(height: 2),
        Text(value, style: t.headlineMedium?.copyWith(fontWeight: FontWeight.w700)),
        if (sub != null) Text(sub, style: t.bodySmall?.copyWith(color: Theme.of(c).colorScheme.onSurfaceVariant)),
      ]),
    );
  }

  Widget _salesTable(BuildContext c, Map d) {
    final t = Theme.of(c).textTheme;
    final head = t.labelMedium?.copyWith(color: Theme.of(c).colorScheme.onSurfaceVariant);
    const cols = ['today', '30_days', '60_days', '90_days'];
    const names = ['Today', '30 days', '60 days', '90 days'];
    Widget cell(String s, {TextStyle? st}) => Padding(padding: const EdgeInsets.symmetric(vertical: 7), child: Text(s, textAlign: TextAlign.end, style: st));
    return Table(
      columnWidths: const {0: FlexColumnWidth(1.1)},
      children: [
        TableRow(children: [cell('', st: head), for (final n in names) cell(n, st: head)]),
        TableRow(children: [cell('Qty sold', st: head), for (final k in cols) cell(n(d['net_qty_$k']), st: t.titleMedium)]),
        TableRow(children: [cell('Value', st: head), for (final k in cols) cell(_money(d['sale_value_incl_tax_$k']), st: t.titleMedium)]),
      ],
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Product')),
        body: FutureBuilder<Map?>(
          future: Api.detail(code),
          builder: (c, s) {
            if (s.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
            if (s.hasError) return Center(child: Padding(padding: const EdgeInsets.all(20), child: Text('${s.error}')));
            final d = s.data;
            if (d == null) return const Center(child: Text('Not found'));
            final t = Theme.of(c).textTheme;
            final cs = Theme.of(c).colorScheme;
            final qty = num.tryParse('${d['qty']}');
            final pack = num.tryParse('${d['conversion_factor']}');
            String? packs;
            if (qty != null && pack != null && pack > 1) {
              final p = qty / pack;
              packs = '${p == p.roundToDouble() ? p.toInt().toString() : p.toStringAsFixed(1)} packs of ${n(pack)}';
            }
            final hasSales = d['net_qty_today'] != null;
            final low = qty != null && qty <= 0;

            return ListView(padding: const EdgeInsets.all(16), children: [
              Text('${d['name']}', style: t.titleLarge?.copyWith(fontWeight: FontWeight.w600)),
              const SizedBox(height: 4),
              Text('${d['generic']}', style: t.bodyLarge),
              Text('${d['company']}', style: t.bodyMedium?.copyWith(color: cs.onSurfaceVariant)),
              const SizedBox(height: 16),
              Card(
                elevation: 0,
                color: low ? cs.errorContainer : cs.secondaryContainer,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(children: [
                    _big(c, 'In stock', n(d['qty']), sub: packs),
                    _big(c, 'Price', 'Rs ${n(d['price'])}'),
                  ]),
                ),
              ),
              const SizedBox(height: 8),
              Card(
                elevation: 0,
                color: cs.surfaceContainerHighest,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                  child: Column(children: [
                    _row(c, 'Supplier', '${d['supplier']}'),
                    _row(c, 'Last sold', _date(d['last_sale_date'])),
                    _row(c, 'Last received', _date(d['last_receive_date'])),
                  ]),
                ),
              ),
              if (hasSales) ...[
                const SizedBox(height: 8),
                Card(
                  elevation: 0,
                  color: cs.surfaceContainerHighest,
                  child: Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 8), child: _salesTable(c, d)),
                ),
              ],
              const SizedBox(height: 4),
              Theme(
                data: Theme.of(c).copyWith(dividerColor: Colors.transparent),
                child: ExpansionTile(
                  tilePadding: const EdgeInsets.symmetric(horizontal: 4),
                  title: const Text('More details'),
                  children: [
                    _row(c, 'Code', '${d['code']}'),
                    _row(c, 'Pack size', n(d['conversion_factor'])),
                    _row(c, 'Pack valid', d['pack_valid'] == true ? 'Yes' : 'No'),
                    _row(c, 'Tax %', n(d['tax_percent'])),
                    _row(c, 'Taxable', d['is_taxable'] == true ? 'Yes' : 'No'),
                    _row(c, 'Added on', _date(d['creation_date'])),
                    if (hasSales) ...[
                      const Divider(),
                      for (final e in const [['Today', 'today'], ['30 days', '30_days'], ['60 days', '60_days'], ['90 days', '90_days']])
                        _row(c, 'Sales excl. tax (${e[0]})', _money(d['sale_value_excl_tax_${e[1]}'])),
                    ],
                  ],
                ),
              ),
            ]);
          },
        ),
      );
}
