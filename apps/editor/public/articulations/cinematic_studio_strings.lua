-- Cinematic Studio Strings (Kontakt) mapper.
--
-- Load one CSS section patch (for example "CSS 1st Violins.nki") in a Kontakt slot on MIDI
-- channel 1 (Omni also works) with the library's default Config settings:
--
--   CC58  Keyswitch CC  -- articulation, legato, and con sordino, by value range
--   CC1   Dynamics      -- long articulations; also the short and pizzicato type selectors
--   CC2   Vibrato       -- crossfades to the non-vibrato sustains; held at full vibrato
--   CC59  Round-robin reset
--   CC64  Re-bow        -- repeated notes in legato mode re-bow while it is held
--
-- Shorts and the pizzicato family follow whichever of CC58 and CC1 arrived last, so each short
-- selection also moves CC1 to the same type. Otherwise a later dynamics value, or a seek chase
-- that replays CC1 after CC58, would silently swap spiccato for staccato.
--
-- Everything is selected through the Keyswitch CC rather than keyswitch notes: the CC values are
-- fixed by the CSS manual, survive transposition, and are restored by seek chase. All three
-- Keyswitch-CC functions share one controller; chase replays each distinct value in the order it
-- was last sent, and every phrase-starting note re-sends the complete state with the articulation
-- last, so the restored articulation always follows the legato and con sordino states.
--
-- Each note arrives with a resolved `technique` and with how it joins its neighbours
-- (`connection` from the previous note, `nextConnection` into the next). Viritura derives these
-- from the notation and lets the score override them per note. Streams without them fall back to
-- the written marks.
--
-- Timing compensation, measured by rendering CSS 1.7.1 through Kontakt 8 (1st Violins and Cellos).
-- Onsets are where a note reaches 10 dB below its peak, the point that reproduces the manual's
-- 60 ms for shorts:
--   shorts, pizzicato family, measured tremolo   55-85 ms (manual: 60 ms)
--   sustain attacks     ~160 ms at p, ~130 ms at mf, ~95 ms at ff
--   marcato / tremolo / trill / harmonics attacks   ~100 / ~100 / ~130 / ~250 ms
--   legato arrivals     Low Latency uses three velocity zones like Expressive (the manual lists
--                       two). New pitch: midpoint ~316 / 271 / 181 ms and settled ~360 / 300 ms
--                       for slow / medium / fast; leaps run ~50 ms later than steps, and single
--                       transitions vary by +-100 ms. The manual's "150 ms" matches when the glide
--                       starts at fast speed, not when the new note is heard. Cellos settle
--                       ~90 ms and basses ~170 ms later than violins and violas.
--   marcato legato      velocity and mode do not matter: midpoint ~146 ms
--   re-bow              the bow change dips at +20, +60, or +190 ms (three round robins)
--   legato mode         a note that starts a slur has the same attack timing as a detached note,
--                       but plays ~6 dB louder (polyphonic mode is attenuated, presumably so
--                       chords balance) and keeps swelling for ~250 ms
--
-- The library sees a monophonic line in legato mode, where a note-on over a still-held note is
-- always a transition: switching Legato On after a note has started does not make that note a
-- legato source. So every note is held back until the next onset shows what follows it. A note
-- followed by a legato or portamento transition overlaps it; one followed by a re-bow releases
-- just before the re-bowed note-on; one followed by a legato-mode attack or by its own pitch
-- stops just before that note's Keyswitch CC. Single-line sustains and marcatos always attack in
-- legato mode so they match slurred phrases in level. Any other long note rings until just before
-- the next beat, overlapping the next attack in polyphonic mode. Simultaneous notes switch legato
-- off for the chord.

local CHANNEL = 0

local KEYSWITCH_CC = 58
local DYNAMICS_CC = 1
local VIBRATO_CC = 2
local ROUND_ROBIN_CC = 59
local REBOW_CC = 64

-- Keyswitch CC values: the centre of each documented range.
local SUSTAIN = 3 -- 0-5    Sustain, Low Latency legato
local SPICCATO = 13 -- 11-15
local STACCATISSIMO = 18 -- 16-20
local STACCATO = 23 -- 21-25
local SFZ = 28 -- 26-30
local PIZZICATO = 33 -- 31-35
local BARTOK = 38 -- 36-40
local COL_LEGNO = 43 -- 41-45
local TRILL = 48 -- 46-50
local HARMONICS = 53 -- 51-55
local TREMOLO = 58 -- 56-60
local MEASURED_TREMOLO = 63 -- 61-65  synced to the host tempo
local MARCATO = 68 -- 66-70  Marcato without spiccato overlay
local LEGATO_ON = 78 -- 76-80
local LEGATO_OFF = 83 -- 81-85
local CON_SORDINO_ON = 88 -- 86-90
local CON_SORDINO_OFF = 93 -- 91-95

local TECHNIQUES = {
    sustain = SUSTAIN,
    staccato = STACCATO,
    spiccato = SPICCATO,
    staccatissimo = STACCATISSIMO,
    sfz = SFZ,
    marcato = MARCATO,
    pizzicato = PIZZICATO,
    bartok = BARTOK,
    colLegno = COL_LEGNO,
    tremolo = TREMOLO,
    measuredTremolo = MEASURED_TREMOLO,
    trill = TRILL,
    harmonic = HARMONICS,
}

local SHORT = {
    [SPICCATO] = true,
    [STACCATISSIMO] = true,
    [STACCATO] = true,
    [SFZ] = true,
    [PIZZICATO] = true,
    [BARTOK] = true,
    [COL_LEGNO] = true,
}

-- Single-line sustains and marcatos always play in legato mode, which CSS plays ~6 dB louder than
-- polyphonic mode. Keeping detached notes in the same mode keeps them level with slurred phrases,
-- at the cost of stopping the previous note before each new attack.
local ALWAYS_LEGATO = {
    [SUSTAIN] = true,
    [MARCATO] = true,
}

-- The CC1 position that selects each short or pizzicato type (measured boundaries: spiccato
-- 0-6, staccatissimo 8-64, staccato 68-120, sfz 124-127; pizzicato 0-8, Bartok 16-112,
-- col legno 120-127).
local SHORT_SELECTOR = {
    [SPICCATO] = 0,
    [STACCATISSIMO] = 36,
    [STACCATO] = 94,
    [SFZ] = 127,
    [PIZZICATO] = 0,
    [BARTOK] = 64,
    [COL_LEGNO] = 127,
}

local SHORT_DELAY = 0.060 -- documented short-note delay; measured 55-85 ms
-- Sustain attacks speed up with dynamics: delay = SLOW - RANGE * dynamics.
local SUSTAIN_ATTACK_SLOW = 0.185
local SUSTAIN_ATTACK_RANGE = 0.095
local ATTACK_DELAYS = {
    [MARCATO] = 0.100,
    [TREMOLO] = 0.100,
    [MEASURED_TREMOLO] = 0.065,
    [TRILL] = 0.130,
    [HARMONICS] = 0.250,
}
local REBOW_DELAY = 0.060 -- median of the three re-bow round robins

-- Legato speed follows velocity in both legato modes: slow (<= 64), medium (65-100), and fast
-- (>= 101). Velocities below 20 play portamento, which lands ~60 ms after a slow transition.
-- Delays sit between where the new pitch crosses the interval midpoint and where it settles.
local TRANSITIONS = {
    slow = { delay = 0.330, velocity = 40 },
    medium = { delay = 0.290, velocity = 80 },
    fast = { delay = 0.240, velocity = 120 },
    portamento = { delay = 0.390, velocity = 10 },
}
-- Marcato legato ignores the speed zones; velocity above 75 only accents the note.
local MARCATO_TRANSITION_DELAY = 0.180
-- Lower sections glide longer before the new pitch settles (measured over slow / medium / fast:
-- violas level with violins, cellos +60-120 ms, basses +130-200 ms). Attacks and shorts match
-- across sections. `slot.instrument` is the catalog instrument of the slot being mapped.
local SECTION_TRANSITION_OFFSETS = {
    ["strings.cello"] = 0.090,
    ["strings.contrabass"] = 0.170,
}
local SECTION_TRANSITION_OFFSET = SECTION_TRANSITION_OFFSETS[slot and slot.instrument or ""] or 0

local LONG_VELOCITY = 80
local MARCATO_ACCENT_VELOCITY = 100 -- marcato accents notes above 75
local MARCATO_VELOCITY = 70

local SPICCATO_MAX_SECONDS = 0.2 -- fallback only: staccato notes this short use spiccato
local RELEASE_GAP = 0.04 -- long notes without a transition end this long before the next beat
local REBOW_GAP = 0.005 -- re-bowed notes end just before the next note-on
local REBOW_HOLD = 0.05 -- CC64 stays down this long after a re-bowed note-on
local MIN_LENGTH = 0.02
local SWITCH_LEAD = 0.02 -- Keyswitch CC lead before the note-on
local STEP = 0.001 -- separation that keeps same-burst messages strictly ordered
-- Reset state goes out before the longest lead (portamento plus its switch). The host accepts
-- MIDI up to 0.5 s before the score starts and pre-rolls that much on every start and seek.
local RESET_LEAD = 0.45
local CONTIGUOUS = 0.01 -- a note within this gap of the previous note's end connects to it
local TRILL_INTERVAL = 2 -- notation does not yet carry the trill interval; whole tone
local ROUND_ROBIN_SEED = 1

local function to_data(value)
    local scaled = math.floor(value * 127 + 0.5)
    if scaled < 0 then
        return 0
    elseif scaled > 127 then
        return 127
    end
    return scaled
end

local function to_velocity(value)
    local data = to_data(value)
    if data < 1 then
        return 1
    end
    return data
end

-- Fallback when the stream carries no resolved technique: read the written marks.
local function written_articulation(note)
    local marks = note.articulations
    local playing = note.state
    if playing.pizzicato then
        return PIZZICATO
    elseif playing.trill then
        return TRILL
    elseif playing.tremolo then
        return TREMOLO
    elseif playing.harmonic then
        return HARMONICS
    elseif marks.staccatissimo then
        return STACCATISSIMO
    elseif marks.staccato then
        if marks.accent or marks.marcato then
            return SFZ
        elseif note.duration <= SPICCATO_MAX_SECONDS then
            return SPICCATO
        end
        return STACCATO
    elseif marks.accent or marks.marcato then
        return MARCATO
    end
    return SUSTAIN
end

local function articulation_for(note)
    if note.technique ~= nil then
        return TECHNIQUES[note.technique] or SUSTAIN
    end
    return written_articulation(note)
end

-- How the next note joins this one. Without a resolved connection, a slur means legato.
local function next_connection(note)
    if note.nextConnection ~= nil then
        return note.nextConnection
    elseif note.articulations.legato then
        return "legato"
    end
    return "detached"
end

local function keeps_legato(connection)
    return connection == "legato" or connection == "portamento" or connection == "rebow"
end

local function keyswitch(time, value)
    midi.cc(time, KEYSWITCH_CC, value, CHANNEL)
end

local settle_pending -- defined with the release logic below

function reset(time)
    settle_pending(nil)
    state.previous = nil -- last single-note line position: { long, next, end_time, pitch }
    state.group = nil -- notes sharing the current onset: { time, start, switch_time, legato }
    state.last_note_on = nil
    state.articulation = nil
    state.long_active = false
    -- Ahead of every note lead, so the first note (sent early) already has this state.
    local at = time - RESET_LEAD
    midi.cc(at, ROUND_ROBIN_CC, ROUND_ROBIN_SEED, CHANNEL)
    midi.cc(at + STEP, REBOW_CC, 0, CHANNEL)
    midi.cc(at + 2 * STEP, VIBRATO_CC, 127, CHANNEL)
end

function dynamics(time, value)
    if state.long_active then
        midi.cc(time, DYNAMICS_CC, to_data(value), CHANNEL)
    end
end

-- Classify the join into this note as "transition", "rebow", or "attack". Only a long note that
-- directly continues the previous long note of the same articulation can join it in legato mode,
-- and only when that note itself sounded in legato mode: a late Legato On cannot make a sounding
-- note a transition source.
local function join_kind(time, note, articulation)
    local previous = state.previous
    local joinable = previous ~= nil
        and previous.long
        and state.group ~= nil
        and state.group.legato
        and keeps_legato(previous.next)
        and not SHORT[articulation]
        and articulation ~= TRILL
        and articulation == state.articulation
        and math.abs(previous.end_time - time) <= CONTIGUOUS
    if not joinable then
        return "attack"
    end
    local connection = note.connection or previous.next
    if previous.pitch == note.pitch then
        -- A repeated pitch cannot slur; legato mode re-bows it while CC64 is held.
        return (connection == "legato" or connection == "rebow") and "rebow" or "attack"
    elseif connection == "legato" or connection == "portamento" then
        return "transition"
    end
    -- A re-bow onto a new pitch is a fresh attack with no gap.
    return "attack"
end

local function transition_for(note)
    if (note.connection or state.previous.next) == "portamento" then
        return TRANSITIONS.portamento
    end
    return TRANSITIONS[note.legatoSpeed or "medium"] or TRANSITIONS.medium
end

local function marcato_velocity(note)
    if note.articulations.accent or note.articulations.marcato then
        return MARCATO_ACCENT_VELOCITY
    end
    return MARCATO_VELOCITY
end

local function velocity_for(note, articulation, join)
    if join == "transition" and articulation ~= MARCATO then
        return transition_for(note).velocity
    elseif SHORT[articulation] then
        return to_velocity(note.dynamics)
    elseif articulation == MARCATO then
        return marcato_velocity(note)
    end
    return LONG_VELOCITY
end

local function start_delay(note, articulation, join)
    if join == "transition" then
        if articulation == MARCATO then
            return MARCATO_TRANSITION_DELAY
        end
        return transition_for(note).delay + SECTION_TRANSITION_OFFSET
    elseif join == "rebow" then
        return REBOW_DELAY
    elseif SHORT[articulation] then
        return SHORT_DELAY
    elseif articulation == SUSTAIN then
        local dynamics = math.max(0, math.min(1, note.dynamics))
        return SUSTAIN_ATTACK_SLOW - SUSTAIN_ATTACK_RANGE * dynamics
    end
    return ATTACK_DELAYS[articulation] or 0
end

-- Re-send the complete Keyswitch-CC state, articulation last so a seek chase restores it.
local function send_state(time, note, articulation, legato)
    keyswitch(time, note.state.conSordino and CON_SORDINO_ON or CON_SORDINO_OFF)
    if not SHORT[articulation] then
        keyswitch(time + STEP, legato and LEGATO_ON or LEGATO_OFF)
    end
    keyswitch(time + 2 * STEP, articulation)
    local dynamics = SHORT_SELECTOR[articulation] or to_data(note.dynamics)
    midi.cc(time + 3 * STEP, DYNAMICS_CC, dynamics, CHANNEL)
end

-- A second note at the same onset turns the line into a chord: legato must be off.
local function join_chord(articulation)
    local group = state.group
    if group.legato and not SHORT[articulation] then
        keyswitch(group.switch_time + 4 * STEP, LEGATO_OFF)
        keyswitch(group.switch_time + 5 * STEP, articulation)
        group.legato = false
    end
    state.previous = nil
    return group.start
end

-- Whether a pending long note is still notated past `time` (another voice, or a divisi staff). A
-- note of the same pitch cannot keep sounding, because one key cannot sound twice.
local function still_held(pending, time, pitch)
    return not pending.short and pending.pitch ~= pitch and pending.natural_end > time + CONTIGUOUS
end

-- CSS has no automatic divisi: in legato mode a second note over a held one becomes a transition.
-- When voices overlap, the held notes' groups leave legato mode. A group that began with its own
-- attack switches off retroactively, so both voices play at the same level; a group reached by a
-- transition must stay in legato mode until the new onset's own Legato Off.
local function leave_legato_for(held)
    for _, pending in ipairs(held) do
        local group = pending.group
        if group.legato then
            if group.join == "attack" then
                keyswitch(group.switch_time + 4 * STEP, LEGATO_OFF)
                keyswitch(group.switch_time + 5 * STEP, group.articulation)
            end
            group.legato = false
        end
    end
end

-- Whether the previous onset's note must stop before the next note-on: one key cannot sound twice,
-- and in legato mode an attack over a still-held long note would become a transition.
local function must_clear(pending, successor)
    return successor.join == "attack"
        and (pending.pitch == successor.pitch or (successor.legato and not pending.short))
end

-- The release of a note once the next onset is known (or nil when nothing follows).
local function release_time(pending, successor)
    if pending.short then
        return pending.start + pending.duration
    end
    local following = successor and successor.join or pending.following
    if (following == "transition" or following == "legato" or following == "portamento")
        and pending.group.legato
    then
        return pending.natural_end
    elseif following == "rebow" then
        return (successor and successor.start or pending.natural_end - REBOW_DELAY) - REBOW_GAP
    end
    local release = pending.natural_end - RELEASE_GAP
    if successor and must_clear(pending, successor) then
        release = math.min(release, successor.start - SWITCH_LEAD - STEP)
    end
    return release
end

-- Emit the previous onset's notes now that the next onset is known. Returns the earliest start the
-- successor can take, later than requested only when a note could not be cut short enough. Without
-- a successor, `only_id` limits the flush to one note.
function settle_pending(successor, only_id)
    local earliest = successor and successor.start
    local kept = {}
    for _, pending in ipairs(state.pending or {}) do
        if (only_id and pending.id ~= only_id)
            or (successor and still_held(pending, successor.time, successor.pitch))
        then
            table.insert(kept, pending)
        else
            local release = math.max(release_time(pending, successor), pending.start + MIN_LENGTH)
            for _, pitch in ipairs(pending.pitches) do
                midi.note({
                    startTime = pending.start,
                    endTime = release,
                    pitch = pitch,
                    velocity = pending.velocity,
                    channel = CHANNEL,
                    id = pitch == pending.pitch and pending.id or nil,
                })
            end
            if successor and must_clear(pending, successor) then
                earliest = math.max(earliest, release + SWITCH_LEAD + STEP)
            end
        end
    end
    state.pending = kept
    return earliest
end

local function begin_onset(time, note, articulation)
    local held = {}
    for _, pending in ipairs(state.pending or {}) do
        if still_held(pending, time, note.pitch) then
            table.insert(held, pending)
        end
    end
    local overlapping = #held > 0
    local join = overlapping and "attack" or join_kind(time, note, articulation)
    local start = time - start_delay(note, articulation, join)
    local legato = not overlapping
        and (join ~= "attack"
            or keeps_legato(next_connection(note))
            or ALWAYS_LEGATO[articulation] == true)
    leave_legato_for(held)
    start = settle_pending({
        time = time,
        start = start,
        join = join,
        legato = legato and not SHORT[articulation],
        pitch = note.pitch,
    })
    local switch_time = start - SWITCH_LEAD
    -- Never switch before the previous attack, or that note would take this articulation.
    if state.last_note_on and switch_time <= state.last_note_on then
        switch_time = state.last_note_on + STEP
        start = math.max(start, switch_time + 4 * STEP)
    end

    if join == "rebow" then
        midi.cc(switch_time, REBOW_CC, 127, CHANNEL)
        midi.cc(start + REBOW_HOLD, REBOW_CC, 0, CHANNEL)
    elseif join == "attack" then
        send_state(switch_time, note, articulation, legato)
    end
    state.group = {
        time = time,
        start = start,
        switch_time = switch_time,
        legato = legato and not SHORT[articulation],
        join = join,
        articulation = articulation,
    }
    return start, join
end

function note_on(time, note)
    local articulation = articulation_for(note)
    local start, join
    local group = state.group
    local chord = group ~= nil and math.abs(group.time - time) < 1e-6
    if chord then
        start = join_chord(articulation)
        join = "attack"
    else
        start, join = begin_onset(time, note, articulation)
    end

    local pitches = { note.pitch }
    if articulation == TRILL and note.pitch + TRILL_INTERVAL <= 127 then
        pitches[2] = note.pitch + TRILL_INTERVAL
    end
    state.pending = state.pending or {}
    table.insert(state.pending, {
        id = note.id,
        pitch = note.pitch,
        pitches = pitches,
        velocity = velocity_for(note, articulation, join),
        start = start,
        duration = note.duration,
        natural_end = note.startTime + note.duration,
        short = SHORT[articulation] == true,
        following = next_connection(note),
        group = state.group,
    })

    state.articulation = articulation
    state.long_active = not SHORT[articulation]
    state.last_note_on = start
    if not chord then
        state.previous = {
            long = not SHORT[articulation],
            next = next_connection(note),
            end_time = time + note.duration,
            pitch = note.pitch,
        }
    end
end

-- The last onset of a line has no `nextConnection`, so no later onset will settle it.
function note_off(time, note)
    if note.nextConnection == nil then
        settle_pending(nil, note.id)
    end
end

function finish(time)
    settle_pending(nil)
end