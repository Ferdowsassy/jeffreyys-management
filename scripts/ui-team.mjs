export const DEMO_TEAM_CODE = '246810';

export async function unlockTeam(page, teamCode = DEMO_TEAM_CODE) {
  await page.getByRole('heading', {name: 'Schön, dass du da bist.'}).waitFor();
  const code = page.getByLabel('Teamcode');
  const ready = page.getByLabel('Name finden');
  await Promise.race([
    code.waitFor({timeout: 15000}),
    page.locator('.people button').first().waitFor({timeout: 15000}),
  ]);
  if (await code.isVisible()) {
    await code.fill(teamCode);
    await page.getByRole('button', {name: 'Gerät freischalten', exact: true}).click();
    await ready.waitFor();
    await page.locator('.people button').first().waitFor();
  }
}

export async function unlockTeamRequest(request, base) {
  const response = await request.post(base + '/api/team-access', {data: {code: DEMO_TEAM_CODE}});
  if (response.status() !== 200) throw new Error('Teamcode konnte nicht gesetzt werden');
}
