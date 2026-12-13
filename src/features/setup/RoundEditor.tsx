import { useEffect, useState } from 'react';
import type { CatalogClient } from '../../client/catalog';
import { SessionExpiredError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import type { CourseCatalogEntry, CourseVersion, PlayerProfile, TeeProfile } from '../../domain/catalog';
import type { RoundGroup, RoundSetupInput, RoundSnapshot } from '../../domain/setup';
import { compatibleTeeLayouts } from '../../domain/tees';
import { groupStartingHole } from '../../domain/round-navigation';
import { roundTee } from '../../domain/round-tee';
import { HowThisWorks } from '../how-this-works';
import { GroupsBoard } from './GroupsBoard';
import { sortedGroups } from './group-board';
import { SetupPager } from './SetupPager';

/**
 * Which half of a round the editor shows. Event setup shows the course on its Event step and golfers on its Groups
 * step. Both halves stay mounted, so drafts and the course version read survive switching steps.
 */
export type RoundEditorPart = 'course' | 'golfers';

export function RoundEditor({ round, number, saved, courses, players, rosterIds, client, onChange, onPending,
  allowPerGolferTees = false, onDenied, show, firstRoundGroups }: {
  readonly round: RoundSetupInput;
  readonly number: number;
  readonly saved: RoundSnapshot | undefined;
  readonly courses: readonly CourseCatalogEntry[];
  readonly players: readonly PlayerProfile[];
  readonly rosterIds: readonly string[];
  readonly client: CatalogClient;
  readonly onChange: (round: RoundSetupInput) => void;
  readonly onPending: (id: string, pending: boolean) => void;
  readonly allowPerGolferTees?: boolean;
  readonly onDenied?: (failure: Error, expired: boolean) => void;
  /** Show only one half of the round; both when omitted. */
  readonly show?: RoundEditorPart;
  /** Round 1's draft groups, for "Copy from round 1" on later rounds. */
  readonly firstRoundGroups?: readonly RoundGroup[] | undefined;
}) {
  const [loaded, setLoaded] = useState<CourseVersion | null>(null);
  const [failure, setFailure] = useState<{ readonly courseId: string; readonly versionId: string; readonly message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [teeNotice, setTeeNotice] = useState('');
  const [playerQuery, setPlayerQuery] = useState('');
  const [playerPage, setPlayerPage] = useState(0);
  const current = courses.find((course) => course.id === round.courseId);
  const savedMatches = saved?.courseId === round.courseId && saved.courseVersionId === round.courseVersionId;
  const versionId = round.courseVersionId;
  useEffect(() => {
    if (!versionId) return;
    const controller = new AbortController();
    onPending(round.id, true);
    void client.version(round.courseId, versionId, controller.signal).then((value) => {
      if (!controller.signal.aborted) { setLoaded(value); setFailure(null); }
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted && (failure instanceof SessionExpiredError
        || failure instanceof PrivateRequestError && [401, 403, 404].includes(failure.status))) {
        setLoaded(null);
        onDenied?.(failure, failure instanceof SessionExpiredError || failure.status === 401);
      }
      if (!controller.signal.aborted) setFailure({
        courseId: round.courseId, versionId, message: failure instanceof Error ? failure.message : 'Could not load the selected version.',
      });
    }).finally(() => { if (!controller.signal.aborted) onPending(round.id, false); });
    return () => { controller.abort(); onPending(round.id, false); };
  }, [attempt, client, onDenied, onPending, round.courseId, round.id, versionId]);
  const profiles: readonly TeeProfile[] = loaded?.id === versionId && loaded.courseId === round.courseId ? loaded.data.teeProfiles
    : savedMatches ? [saved.teeProfile, ...(saved.playerTees ?? []).map((entry) => entry.profile)]
      .filter((profile, index, list) => list.findIndex((other) => other.id === profile.id) === index) : [];
  const error = failure?.courseId === round.courseId && failure.versionId === versionId ? failure.message : '';
  const term = query.trim().toLowerCase();
  const matches = courses.filter((course) => `${course.name} ${course.location}`.toLowerCase().includes(term));
  const choices = courses.filter((course) => course.id === round.courseId || matches.includes(course));
  const sourceTee = profiles.find((profile) => profile.id === round.teeProfileId);
  const hasVersion = loaded?.id === versionId && loaded.courseId === round.courseId;
  const tee = sourceTee && (hasVersion ? roundTee(sourceTee, round.roundSide) : sourceTee);
  const playingProfiles = hasVersion ? profiles.flatMap((profile) => {
    const selected = roundTee(profile, round.roundSide);
    return selected ? [selected] : [];
  }) : profiles;
  const totalRating = tee?.ratings.find((rating) => rating.type === 'Total');
  const visiblePlayers = rosterIds.filter((id) => (players.find((player) => player.id === id)?.displayName ?? 'Saved player')
    .toLowerCase().includes(playerQuery.trim().toLowerCase()));
  const pageSize = 12;
  const page = Math.min(playerPage, Math.max(0, Math.ceil(visiblePlayers.length / pageSize) - 1));
  const pagePlayers = visiblePlayers.slice(page * pageSize, (page + 1) * pageSize);
  function clearCourseSelection(courseId: string, courseVersionId: string) {
    if (round.playerTeeSelections?.length) setTeeNotice('Personal tee selections cleared because the course or version changed. Assign tees from the selected version again.');
    onChange({ ...round, courseId, courseVersionId, teeProfileId: 0, roundSide: 'full', playerTeeSelections: [] });
  }
  const locked = saved?.scoringStarted === true;
  return <section>
    {/* Both halves depend on the version read (the tee here, personal tees on Groups), so its error shows on both. */}
    {error && <div><p role="alert">{error} No new tee was selected.</p>
      <button type="button" onClick={() => { setAttempt((previous) => previous + 1); }}>Retry round {number} version</button>
    </div>}
    <div className="setup-round-part" hidden={show === 'golfers'}>
    <label>Round {number} date<input type="date" min="0001-01-01" max="9999-12-31" value={round.startDate ?? ''} onChange={(event) => {
      onChange({ ...round, startDate: event.target.value });
    }} /></label>
    <label>Round {number} tee time<input type="time" value={round.teeTime ?? ''} onChange={(event) => {
      onChange({ ...round, teeTime: event.target.value });
    }} /></label>
    <HowThisWorks>
      <p>The date is the course-local calendar day, separate from the tee time. The tee time is the first group's
        start in the course's local time; group departures are not calculated. Schedule edits never unlock saved
        scoring inputs.</p>
    </HowThisWorks>
    <fieldset className="setup-round" disabled={locked}>
    <legend>Round {number}{saved ? ' (saved; retained)' : ''}</legend>
    {locked && <p>Locked after scoring. Saved course, tee, players and groups cannot be changed.</p>}
    <label>Round {number} name<input required maxLength={100} value={round.name} onChange={(event) => { onChange({ ...round, name: event.target.value }); }} /></label>
    <label>Find courses for round {number}<input type="search" value={query} onChange={(event) => { setQuery(event.target.value); }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} /></label>
    {term && matches.length === 0 && <p>No courses match your search. Your selected course is retained.</p>}
    <label>Round {number} course<select required value={round.courseId} onChange={(event) => {
      clearCourseSelection(event.target.value, '');
    }}><option value="">Choose a saved course</option>
      {saved && !courses.some((course) => course.id === saved.courseId) && <option value={saved.courseId}>{saved.course.name} (saved course)</option>}
      {choices.map((course) => <option value={course.id} key={course.id}>{course.name} — {course.location}</option>)}
    </select></label>
    <label>Round {number} course version<select required value={versionId} disabled={!round.courseId} onChange={(event) => {
      clearCourseSelection(round.courseId, event.target.value);
    }}><option value="">Choose an explicit version</option>
      {saved?.courseId === round.courseId && saved.courseVersionId !== current?.currentVersionId && <option value={saved.courseVersionId}>Saved captured version</option>}
      {versionId !== '' && versionId !== current?.currentVersionId
        && !(saved?.courseId === round.courseId && saved.courseVersionId === versionId)
        && <option value={versionId}>Retained selected version</option>}
      {current && <option value={current.currentVersionId}>{savedMatches && saved.courseVersionId === current.currentVersionId ? 'Saved captured version (latest published)' : 'Latest published version'}</option>}
    </select></label>
    <label>Round {number} tee profile<select required value={round.teeProfileId || ''} disabled={profiles.length === 0} onChange={(event) => {
      const selected = profiles.find((profile) => profile.id === Number(event.target.value));
      const side = selected?.holeCount === 18 ? round.roundSide ?? 'full' : 'full';
      const layout = selected && roundTee(selected, side);
      const retained = (round.playerTeeSelections ?? []).filter((entry) => {
        const personal = profiles.find((profile) => profile.id === entry.teeProfileId);
        const personalLayout = personal && roundTee(personal, side);
        return layout && personalLayout && layout.id !== personalLayout.id && compatibleTeeLayouts(layout, personalLayout);
      });
      if (retained.length !== (round.playerTeeSelections?.length ?? 0)) setTeeNotice('Personal tee selections that no longer differ from, or are incompatible with, the default tee were cleared. Review golfer tees before saving.');
      onChange({ ...round, teeProfileId: Number(event.target.value), roundSide: side, playerTeeSelections: retained,
        groups: round.groups.map((group) => ({ ...group, startingHole: layout?.holes.some((hole) => hole.number === group.startingHole)
          ? group.startingHole ?? 1 : layout?.holes[0]?.number ?? 1 })) });
    }}><option value="">Choose a tee and category</option>{profiles.map((profile, index) => <option key={profile.id} value={profile.id}>
      {profile.name} / {profile.category} / {profile.holeCount} holes
      {profiles.some((other) => other.id !== profile.id && other.name === profile.name && other.category === profile.category
        && other.holeCount === profile.holeCount) ? ` / ${profile.totalYardage.toLocaleString('en-US')} yards / par ${String(profile.totalPar)} / choice ${String(index + 1)}` : ''}
    </option>)}</select></label>
    <label>Round {number} holes<select value={round.roundSide ?? 'full'} disabled={!hasVersion || sourceTee?.holeCount !== 18} onChange={(event) => {
      const side = event.target.value;
      if (side !== 'full' && side !== 'front' && side !== 'back' || !sourceTee) return;
      const layout = roundTee(sourceTee, side);
      if (!layout) return;
      const retained = (round.playerTeeSelections ?? []).filter((entry) => {
        const personal = profiles.find((profile) => profile.id === entry.teeProfileId);
        const selected = personal && roundTee(personal, side);
        return selected && compatibleTeeLayouts(layout, selected);
      });
      if (retained.length !== (round.playerTeeSelections?.length ?? 0)) setTeeNotice('Incompatible personal tees cleared. Review golfer tees before saving.');
      onChange({ ...round, roundSide: side, playerTeeSelections: retained,
        groups: round.groups.map((group) => ({ ...group, startingHole: layout.holes.some((hole) => hole.number === group.startingHole)
          ? group.startingHole ?? 1 : layout.holes[0]?.number ?? 1 })) });
    }}>
      <option value="full">{sourceTee?.holeCount === 9 && !round.roundSide ? '9 holes (selected tee)' : 'All holes (selected tee)'}</option>
      {(sourceTee?.holeCount === 18 || round.roundSide === 'front' || round.roundSide === 'back') && <>
        <option value="front">9 holes — Front (1–9)</option><option value="back">9 holes — Back (10–18)</option>
      </>}
    </select></label>
    {tee && <p className="setup-tee-summary">{tee.holeCount} holes · Par {tee.totalPar} · {tee.totalYardage.toLocaleString('en-US')} yards
      {totalRating ? ` · Rating ${String(totalRating.course)} / Slope ${String(totalRating.slope)}` : ' · Total rating unavailable'}
    </p>}
    {teeNotice && <p role="status">{teeNotice}</p>}
    </fieldset>
    </div>
    <div className="setup-round-part" hidden={show === 'course'}>
    <fieldset className="setup-round" disabled={locked}>
    <legend>Round {number} golfers and groups</legend>
    {locked && <p>Locked after scoring. Saved players and groups cannot be changed.</p>}
    <GroupsBoard roundNumber={number} groups={round.groups} rosterIds={rosterIds} players={players} locked={locked}
      firstRoundGroups={firstRoundGroups} firstHole={tee?.holes[0]?.number}
      onChange={(groups) => { onChange({ ...round, groups }); }} />
    <HowThisWorks summary="Up to four golfers per group; every golfer in exactly one.">
      <p>Playing groups are not competition teams. Tap a golfer, then choose their group. Fill in order places
        everyone not in a group; Shuffle deals everyone into even groups.</p>
    </HowThisWorks>
    {round.groups.length > 0 && <details className="setup-shotgun">
      <summary>Shotgun start · starting holes</summary>
      <p>Choose each group's first hole. It is shared by all its games. New Skins carryovers require the entire round
        to be one foursome.</p>
      {sortedGroups(round.groups).map((group) => <label key={group.number}>
        Round {number} Group {group.number} starting hole
        <select value={groupStartingHole(group, tee?.holes ?? []) ?? ''} disabled={!tee} onChange={(event) => {
          onChange({ ...round, groups: round.groups.map((item) => item.number === group.number
            ? { ...item, startingHole: Number(event.target.value) } : item) });
        }}>
          {!tee && <option value="">Choose a tee first</option>}
          {tee && group.startingHole !== undefined && !tee.holes.some((hole) => hole.number === group.startingHole)
            && <option value={group.startingHole}>Hole {group.startingHole} unavailable — choose again</option>}
          {tee?.holes.map((hole) => <option key={hole.number} value={hole.number}>Hole {hole.number}</option>)}
        </select>
      </label>)}
    </details>}
    </fieldset>
    {allowPerGolferTees && <fieldset className="setup-round"><legend>Personal tees · round {number}</legend>
      <HowThisWorks>
        <p>The organizer assigns tees separately for each round. The common tee is the default. Only tees with
          matching hole numbers and hole count are available.</p>
      </HowThisWorks>
      {!tee && <p>Choose the default tee before assigning personal tees.</p>}
      {/* Search and paging only browse, so they stay outside the locked fields and usable after scoring. */}
      <label>Find round golfers<input type="search" value={playerQuery} onChange={(event) => {
        setPlayerQuery(event.target.value); setPlayerPage(0);
      }} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} /></label>
      {visiblePlayers.length === 0 && rosterIds.length > 0
        && <p>No golfers match your search. Personal tees are retained.</p>}
      <fieldset className="setup-fields" disabled={locked}>
      {pagePlayers.map((id) => {
        const selection = round.playerTeeSelections?.find((entry) => entry.playerId === id);
        const selected = playingProfiles.find((profile) => profile.id === selection?.teeProfileId);
        const compatible = tee ? playingProfiles.filter((profile) => profile.id !== tee.id && compatibleTeeLayouts(tee, profile)) : [];
        return <label key={id}>{players.find((player) => player.id === id)?.displayName ?? 'Saved player'} — round {number} tee
          <select value={selection?.teeProfileId ?? ''} disabled={!tee || error !== ''} onChange={(event) => {
            const others = (round.playerTeeSelections ?? []).filter((entry) => entry.playerId !== id);
            onChange({ ...round, playerTeeSelections: event.target.value === '' ? others
              : [...others, { playerId: id, teeProfileId: Number(event.target.value) }] });
          }}>
            <option value="">Default{tee ? ` — ${tee.name} / ${tee.category}` : ''}</option>
            {selection && !compatible.some((profile) => profile.id === selection.teeProfileId)
              && <option value={selection.teeProfileId}>{selected ? `${selected.name} / ${selected.category}` : 'Retained tee unavailable'} — review required</option>}
            {compatible.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} / {profile.category} / {profile.holeCount} holes / {profile.totalYardage.toLocaleString('en-US')} yards / Par {profile.totalPar}</option>)}
          </select>
        </label>;
      })}
      </fieldset>
      <SetupPager page={page} count={visiblePlayers.length} size={pageSize} label="round golfers"
        onChange={setPlayerPage} />
    </fieldset>}
  </div></section>;
}
