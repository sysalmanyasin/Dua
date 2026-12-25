export default {
  id: 'access',
  title: 'Users & access',
  icon: 'key',
  nav: { order: 90 },
  permission: 'users.manage',
  routes: [{ path: '/access', title: 'Users & access', desc: 'People, roles and permissions', load: () => import('./ui/page.js') }],
};
