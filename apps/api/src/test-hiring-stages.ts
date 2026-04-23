import { loadHiringApplicantsFromGoogleSheet } from './common/hiring-google-sheets';
const hiringLink = 'https://docs.google.com/spreadsheets/d/1h5s0cX8RhL6UniX3sSBfJcsQ3IYFVbddwtAqV3k6of4/edit?usp=sharing';
(async () => {
  const applicants = await loadHiringApplicantsFromGoogleSheet(hiringLink, { source: 'website', stage: 'applied' });
  const stages = applicants.reduce((acc, a) => { acc[a.stage] = (acc[a.stage] || 0) + 1; return acc; }, {});
  console.log('Stages distribution:', stages);
})();
