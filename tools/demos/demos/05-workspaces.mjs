import { townhouse } from '../setups.mjs';

export default {
  name: 'workspaces',
  title: 'Workspaces',
  topic: 'Basics',
  about: 'Model, Arch, Design and Previz arrange the app for the job: solids, walls and plans, materials, scenes and renders.',
  setup: townhouse,
  async steps(h) {
    const { page } = h;
    await page.locator('.views button', { hasText: 'Notes' }).click();
    await h.caption('Workspaces arrange the app for the job');
    await h.click(page.getByRole('tab', { name: 'Arch' }));
    await h.caption('Arch: floors on the left, wall and door settings on the right');
    await h.click(page.locator('.floors-list li', { hasText: 'Upper' }), { after: 1500 });
    await h.click(page.locator('.floors-list li', { hasText: '3D' }));
    await h.caption('Design: colours, finishes, textures and the Library');
    await h.click(page.getByRole('tab', { name: 'Design' }));
    await h.caption('Previz: scenes and cameras, sun, renders and the timeline');
    await h.click(page.getByRole('tab', { name: 'Previz' }));
    await h.click(page.getByRole('tab', { name: 'Model' }));
  },
};
