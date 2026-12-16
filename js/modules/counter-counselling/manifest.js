export default {
  id: 'counter-counselling',
  title: 'Counselling',
  icon: 'clipboard',
  // Hidden from the side menu until Foundation lists the module in DEFAULT_LAYOUT (js/shared/navLayout.js, Foundation-owned; see the brief's
  // "Foundation requests"). The pages work and are reachable by their routes meanwhile.
  nav: { order: 87, hidden: true },
  permission: null, // each page says who may open it (the database checks again)
  routes: [
    {
      path: '/counter-counselling',
      title: 'Upcoming',
      desc: 'Visits, WhatsApp reminders and check-in',
      permission: 'counter_counselling.view',
      load: () => import('./ui/upcoming.js'),
    },
    {
      path: '/counter-counselling/schedule',
      title: 'Monthly Schedule',
      desc: 'Assign, reschedule and cancel counselling dates',
      permission: 'counter_counselling.view',
      load: () => import('./ui/schedule.js'),
    },
    {
      path: '/counter-counselling/companies',
      title: 'Companies',
      desc: 'Companies, representatives and WhatsApp numbers',
      permission: 'counter_counselling.view',
      load: () => import('./ui/companies.js'),
    },
    {
      path: '/counter-counselling/profile',
      title: 'Reports',
      desc: 'Company profile, attendance and timeline',
      permission: 'counter_counselling.view',
      load: () => import('./ui/profile.js'),
    },
  ],
};
