export default {
  id: 'counter-counselling',
  title: 'Counselling',
  icon: 'clipboard',
  // Listed in the Sell group in the shared sidebar layout.
  nav: { order: 87 },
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
