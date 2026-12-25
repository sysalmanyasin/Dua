export default {
  id: 'agico-claims',
  title: 'AGICO Claims',
  icon: 'clipboard',
  nav: { order: 87 },
  permission: null, // each page below says who may open it
  routes: [
    {
      path: '/agico',
      title: 'AGICO Claims',
      desc: 'Totals by month and what needs attention',
      permission: 'agico.view',
      load: () => import('./ui/dashboard.js'),
    },
    {
      path: '/agico/claims',
      title: 'Claims',
      desc: 'Search, correct and export claims',
      permission: 'agico.view',
      load: () => import('./ui/claims.js'),
    },
    {
      path: '/agico/review',
      title: 'Review',
      desc: 'Missing details, warnings and held e-mails',
      permission: 'agico.view',
      load: () => import('./ui/review.js'),
    },
    {
      path: '/agico/mail',
      title: 'E-mail',
      desc: 'Imported e-mails, documents and automation',
      permission: 'agico.view',
      load: () => import('./ui/mail.js'),
    },
  ],
};
