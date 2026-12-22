-- Cinematic Studio Strings (Kontakt) mapper.
--
-- Load one CSS section patch (for example "CSS 1st Violins.nki") in a Kontakt slot on MIDI
-- channel 1 (Omni also works) with the library's default Config settings:
--
--   CC58  Keyswitch CC  -- articulation, legato, and con sordino, by value range
--   CC1   Dynamics      -- long articulations; also the short-note type selector
--   CC59  Round-robin reset
--
-- Everything is selected through the Keyswitch CC rather than keyswitch notes: the CC values are
-- fixed by the CSS manual, survive transposition, and are restored by seek chase. All three
-- Keyswitch-CC functions share one controller, and chase replays only its last value, so every
-- phrase-starting note re-sends the complete state with the articulation last.
--
-- Timing compensation (CSS manual, v1.7):
--   short notes   60 ms from note-on to their rhythmic peak
--   legato        Low Latency mode, ~150 ms transition at the medium speed
--
-- The library sees a monophonic line in legato mode. Notes slurred into the next note
-- (`articulations.legato`) overlap it; every other long note releases slightly early so a new
-- phrase always starts with a fresh attack. Simultaneous notes switch legato off for the chord.

local CHANNEL = 0

local KEYSWITCH_CC = 58
local DYNAMICS_CC = 1
local ROUND_ROBIN_CC = 59

-- Keyswitch CC values: the centre of each documented range.
local SUSTAIN = 3 -- 0-5    Sustain, Low Latency legato
local SPICCATO = 13 -- 11-15
local STACCATISSIMO = 18 -- 16-20
local STACCATO = 23 -- 21-25
local SFZ = 28 -- 26-30
local PIZZICATO = 33 -- 31-35
local TRILL = 48 -- 46-50
local HARMONICS = 53 -- 51-55
local TREMOLO = 58 -- 56-60
local MARCATO = 68 -- 66-70  Marcato without spiccato overlay
local LEGATO_ON = 78 -- 76-80
local LEGATO_OFF = 83 -- 81-85
local CON_SORDINO_ON = 88 -- 86-90
local CON_SORDINO_OFF = 93 -- 91-95

local SHORT = {
    [SPICCATO] = true,
    [STACCATISSIMO] = true,
    [STACCATO] = true,
    [SFZ] = true,
    [PIZZICATO] = true,
}

local SHORT_DELAY = 0.060 -- documented short-note delay
local LEGATO_DELAY = 0.150 -- documented Low Latency medium-speed transition
local LONG_ATTACK_DELAY = 0.0 -- undocumented; raise if first notes of phrases sound late

-- Legato speed follows velocity. Low Latency has a medium and a fast speed; 60 stays in the medium
-- zone under either plausible split (<= 64 or <= 100) and above the portamento threshold (<= 20).
local LEGATO_VELOCITY = 60
local LONG_VELOCITY = 80
local MARCATO_ACCENT_VELOCITY = 100 -- marcato accents notes above 75
local MARCATO_VELOCITY = 70

local SPICCATO_MAX_SECONDS = 0.2 -- staccato notes this short or shorter use spiccato
local RELEASE_GAP = 0.04 -- detached long notes end early so they never overlap the next attack
local MIN_LENGTH = 0.02
local SWITCH_LEAD = 0.02 -- Keyswitch CC lead before the note-on
local STEP = 0.001 -- separation that keeps same-burst messages strictly ordered
local CONTIGUOUS = 0.01 -- a slurred note within this gap of the next note connects to it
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

local function articulation_for(note)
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

local function keyswitch(time, value)
    midi.cc(time, KEYSWITCH_CC, value, CHANNEL)
end

function reset(time)
    state.previous = nil -- last single-note line position: { long, legato_out, end_time, pitch }
    state.group = nil -- notes sharing the current onset: { time, start, switch_time, legato }
    state.last_note_on = nil
    state.articulation = nil
    state.long_active = false
    midi.cc(time, ROUND_ROBIN_CC, ROUND_ROBIN_SEED, CHANNEL)
end

function dynamics(time, value)
    if state.long_active then
        midi.cc(time, DYNAMICS_CC, to_data(value), CHANNEL)
    end
end

local function is_transition(time, note, articulation)
    local previous = state.previous
    return previous ~= nil
        and not SHORT[articulation]
        and articulation ~= TRILL
        and articulation == state.articulation
        and previous.long
        and previous.legato_out
        and previous.pitch ~= note.pitch
        and math.abs(previous.end_time - time) <= CONTIGUOUS
end

local function start_delay(articulation, transition)
    if transition then
        return LEGATO_DELAY
    elseif SHORT[articulation] then
        return SHORT_DELAY
    end
    return LONG_ATTACK_DELAY
end

local function velocity_for(note, articulation, transition)
    if SHORT[articulation] then
        return to_velocity(note.dynamics)
    elseif articulation == MARCATO then
        if note.articulations.accent or note.articulations.marcato then
            return MARCATO_ACCENT_VELOCITY
        end
        return MARCATO_VELOCITY
    elseif transition then
        return LEGATO_VELOCITY
    end
    return LONG_VELOCITY
end

-- Re-send the complete Keyswitch-CC state, articulation last so a seek chase restores it.
local function send_state(time, note, articulation, legato)
    keyswitch(time, note.state.conSordino and CON_SORDINO_ON or CON_SORDINO_OFF)
    if not SHORT[articulation] then
        keyswitch(time + STEP, legato and LEGATO_ON or LEGATO_OFF)
    end
    keyswitch(time + 2 * STEP, articulation)
    if not SHORT[articulation] then
        midi.cc(time + 3 * STEP, DYNAMICS_CC, to_data(note.dynamics), CHANNEL)
    end
end

-- A second note at the same onset turns the line into a chord: legato must be off.
local function join_chord(note, articulation)
    local group = state.group
    if group.legato and not SHORT[articulation] then
        keyswitch(group.switch_time + 4 * STEP, LEGATO_OFF)
        keyswitch(group.switch_time + 5 * STEP, articulation)
        group.legato = false
    end
    state.previous = nil
    return group.start
end

local function begin_onset(time, note, articulation)
    local transition = is_transition(time, note, articulation)
    local start = time - start_delay(articulation, transition)
    local switch_time = start - SWITCH_LEAD
    -- Never switch before the previous attack, or that note would take this articulation.
    if state.last_note_on and switch_time <= state.last_note_on then
        switch_time = state.last_note_on + STEP
        start = math.max(start, switch_time + 4 * STEP)
    end

    local legato = transition or note.articulations.legato
    if not transition then
        send_state(switch_time, note, articulation, legato)
    end
    state.group = {
        time = time,
        start = start,
        switch_time = switch_time,
        legato = legato and not SHORT[articulation],
    }
    return start, transition
end

function note_on(time, note)
    local articulation = articulation_for(note)
    local start, transition
    local group = state.group
    local chord = group ~= nil and math.abs(group.time - time) < 1e-6
    if chord then
        start = join_chord(note, articulation)
        transition = false
    else
        start, transition = begin_onset(time, note, articulation)
    end

    local natural_end = time + note.duration
    local end_time
    if SHORT[articulation] then
        end_time = start + note.duration
    elseif note.articulations.legato and state.group.legato then
        end_time = natural_end
    else
        end_time = natural_end - RELEASE_GAP
    end
    end_time = math.max(end_time, start + MIN_LENGTH)

    local velocity = velocity_for(note, articulation, transition)
    midi.note({
        startTime = start,
        endTime = end_time,
        pitch = note.pitch,
        velocity = velocity,
        channel = CHANNEL,
        id = note.id,
    })
    if articulation == TRILL and note.pitch + TRILL_INTERVAL <= 127 then
        midi.note({
            startTime = start,
            endTime = end_time,
            pitch = note.pitch + TRILL_INTERVAL,
            velocity = velocity,
            channel = CHANNEL,
        })
    end

    state.articulation = articulation
    state.long_active = not SHORT[articulation]
    state.last_note_on = start
    if not chord then
        state.previous = {
            long = not SHORT[articulation],
            legato_out = note.articulations.legato,
            end_time = natural_end,
            pitch = note.pitch,
        }
    end
end
