import { useEffect, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, ButtonBase, Card, CardContent, Checkbox, FormControlLabel, FormGroup,
  MenuItem, Stack, Switch, TextField, Typography,
} from '@mui/material';
import AddPhotoAlternateIcon from '@mui/icons-material/AddPhotoAlternate';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import SendIcon from '@mui/icons-material/Send';
import { useSnackbar } from 'notistack';
import { PopupArt } from '../../components/popups/PopupArt';
import { PopupDialog, PopupPoster } from '../../components/popups/PopupPoster';
import {
  daysShown, endAfterDays, fromPreset, fromRow, MAX_DAYS, MAX_TIMES, readTimes, toPayload,
} from '../../components/popups/popupForm';
import { preparePopupImage } from '../../components/popups/popupImage';
import {
  contrast, EFFECTS, ENTRANCES, IMAGE_EFFECTS, LAYOUTS, PRESETS, TEXT_EFFECTS, readableOn,
} from '../../components/popups/popupPresets';
import api, { extractData, getErrorMessage } from '../../services/api';
import { brand } from '../../styles/theme';

export const AUDIENCES = [
  { role: 'owner', label: 'PG owners' },
  { role: 'supervisor', label: 'Supervisors' },
  { role: 'staff', label: 'Staff' },
  { role: 'tenant', label: 'Tenants' },
  { role: 'seeker', label: 'Guests looking for a PG' },
];

const COLOURS = [['from', 'Background, top'], ['to', 'Background, bottom'], ['accent', 'Button and art']];
const twoUp = { display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } };

const Section = ({ title, hint, children }) => (
  <Card>
    <CardContent>
      <Typography component="h2" fontWeight={700} sx={{ mb: hint ? 0.25 : 2 }}>{title}</Typography>
      {hint && <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{hint}</Typography>}
      {children}
    </CardContent>
  </Card>
);

const Choice = ({ label, value, options, onChange }) => (
  <TextField select fullWidth size="small" label={label} value={value} onChange={(event) => onChange(event.target.value)}>
    {options.map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
  </TextField>
);

/** `start` is the message being edited, or a copy of one when `copy` is set. */
const PopupEditor = ({ start, copy = false, hostels, onDone, onCancel }) => {
  const { enqueueSnackbar } = useSnackbar();
  const editing = start && !copy ? start : null;
  const [form, setForm] = useState(() => (start ? fromRow(start, copy) : fromPreset()));
  const [roles, setRoles] = useState(start?.roles || ['owner']);
  const [hostelIds, setHostelIds] = useState(start?.hostelIds || null);
  const [storedImage, setStoredImage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [playing, setPlaying] = useState(false);

  const set = (change) => setForm((prev) => ({ ...prev, ...change }));
  const setDesign = (change) => setForm((prev) => ({ ...prev, design: { ...prev.design, ...change } }));

  const days = daysShown(form.startsAt, form.endsAt);
  const setDays = (value) => set({ endsAt: Number(value) >= 1 ? endAfterDays(form.startsAt, Math.min(MAX_DAYS, Math.floor(Number(value)))) : '' });
  // Moving the start keeps the number of days.
  const setStart = (startsAt) => set({ startsAt, endsAt: days ? endAfterDays(startsAt, days) : form.endsAt });

  const imageFrom = start?.hasImage ? start.id : null;
  useEffect(() => {
    if (!imageFrom) return undefined;
    let cancelled = false;
    api.get(`/super-admin/login-popups/${imageFrom}`)
      .then((res) => { if (!cancelled) setStoredImage(extractData(res).image); })
      .catch((err) => { if (!cancelled) enqueueSnackbar(getErrorMessage(err), { variant: 'error' }); });
    return () => { cancelled = true; };
  }, [imageFrom, enqueueSnackbar]);

  const image = form.image === undefined ? storedImage : form.image;
  const waitingForImage = Boolean(imageFrom) && form.image === undefined && !storedImage;
  const words = readableOn(form.design.from, form.design.to);
  const hardToRead = Math.min(contrast(words, form.design.from), contrast(words, form.design.to)) < 4.5;

  const chooseImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      set({ image: await preparePopupImage(file) });
    } catch (err) {
      enqueueSnackbar(err.message, { variant: 'error' });
    }
  };

  const save = async (isActive) => {
    setSaving(true);
    const body = {
      ...toPayload(form, isActive), roles, hostelIds, ...(copy && form.image === undefined ? { image: storedImage } : {}),
    };
    try {
      if (editing) await api.put(`/super-admin/login-popups/${editing.id}`, body);
      else await api.post('/super-admin/login-popups', body);
      enqueueSnackbar(isActive
        ? 'Popup message is on. People see it after their next login, or within a few minutes if they are logged in.'
        : 'Draft saved.', { variant: 'success' });
      onDone();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      setSaving(false);
    }
  };

  return (
    <Box sx={{ display: 'grid', gap: 2.5, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 430px' } }}>
      <Stack spacing={2.5}>
        <Section title="Template" hint="Picking one fills in the words, colours and effects. Change anything after that.">
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(118px, 1fr))' }}>
            {PRESETS.map((preset) => {
              const { from, to, accent, art } = preset.design;
              const picked = form.template === preset.template;
              return (
                <ButtonBase
                  key={preset.template}
                  aria-pressed={picked}
                  onClick={() => set({
                    template: preset.template,
                    title: preset.title,
                    message: preset.message,
                    buttonLabel: preset.buttonLabel,
                    design: { ...preset.design, layout: form.design.layout },
                  })}
                  sx={{
                    flexDirection: 'column',
                    gap: 1,
                    p: 1.5,
                    borderRadius: '12px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: readableOn(from, to),
                    background: `linear-gradient(165deg, ${from}, ${to})`,
                    boxShadow: picked ? `0 0 0 2px #fff, 0 0 0 5px ${brand.parrot}` : 'none',
                    '--lp-accent': accent,
                    '--lp-text': readableOn(from, to),
                    '& svg': { width: 56, height: 56 },
                  }}
                >
                  <PopupArt name={art} />
                  {preset.name}
                </ButtonBase>
              );
            })}
          </Box>
        </Section>

        <Section title="Words">
          <Stack spacing={2}>
            <TextField fullWidth size="small" label="Title" value={form.title} inputProps={{ maxLength: 120 }} onChange={(event) => set({ title: event.target.value })} />
            <TextField
              fullWidth
              multiline
              minRows={3}
              size="small"
              label="Message"
              value={form.message}
              inputProps={{ maxLength: 1000 }}
              helperText={`${form.message.length} of 1000`}
              onChange={(event) => set({ message: event.target.value })}
            />
            <Box sx={twoUp}>
              <TextField size="small" label="Button text" value={form.buttonLabel} inputProps={{ maxLength: 40 }} onChange={(event) => set({ buttonLabel: event.target.value })} />
              <TextField
                size="small"
                label="Button opens (optional)"
                placeholder="https://… or /rent"
                value={form.buttonUrl}
                helperText="Leave empty to only close the message."
                onChange={(event) => set({ buttonUrl: event.target.value })}
              />
            </Box>
          </Stack>
        </Section>

        <Section title="Picture and colours" hint="Without a picture, the template's own drawing is shown.">
          <Stack spacing={2}>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Button component="label" variant="outlined" startIcon={<AddPhotoAlternateIcon />}>
                {image ? 'Change picture' : 'Add your own picture'}
                <input hidden type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={chooseImage} />
              </Button>
              {image && <Button onClick={() => set({ image: null })}>Remove picture</Button>}
            </Box>
            {image && <Choice label="Picture layout" value={form.design.layout} options={LAYOUTS} onChange={(layout) => setDesign({ layout })} />}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              {COLOURS.map(([key, label]) => (
                <TextField
                  key={key}
                  type="color"
                  size="small"
                  label={label}
                  value={form.design[key]}
                  InputLabelProps={{ shrink: true }}
                  inputProps={{ style: { height: 24, cursor: 'pointer' } }}
                  onChange={(event) => setDesign({ [key]: event.target.value })}
                />
              ))}
            </Box>
            {hardToRead && <Alert severity="warning">The words may be hard to read. Use two background colours that are both dark or both light.</Alert>}
          </Stack>
        </Section>

        <Section title="Effects">
          <Box sx={twoUp}>
            <Choice label="Screen effect" value={form.design.effect} options={EFFECTS} onChange={(effect) => setDesign({ effect })} />
            <Choice label="How it opens" value={form.design.entrance} options={ENTRANCES} onChange={(entrance) => setDesign({ entrance })} />
            <Choice label="Title effect" value={form.design.textEffect} options={TEXT_EFFECTS} onChange={(textEffect) => setDesign({ textEffect })} />
            <Choice label="Picture effect" value={form.design.imageEffect} options={IMAGE_EFFECTS} onChange={(imageEffect) => setDesign({ imageEffect })} />
          </Box>
        </Section>

        <Section title="Who sees it, and when">
          <Stack spacing={2}>
            <FormGroup row>
              {AUDIENCES.map(({ role, label }) => (
                <FormControlLabel
                  key={role}
                  label={label}
                  control={(
                    <Checkbox
                      checked={roles.includes(role)}
                      onChange={(event) => setRoles((prev) => (event.target.checked ? [...prev, role] : prev.filter((item) => item !== role)))}
                    />
                  )}
                />
              ))}
            </FormGroup>
            <Choice
              label="PGs"
              value={hostelIds ? 'some' : 'all'}
              options={[{ value: 'all', label: 'All PGs' }, { value: 'some', label: 'Only the PGs I choose' }]}
              onChange={(value) => setHostelIds(value === 'all' ? null : [])}
            />
            {hostelIds && (
              <Autocomplete
                multiple
                size="small"
                options={hostels}
                getOptionLabel={(hostel) => hostel.name}
                getOptionKey={(hostel) => hostel.id}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                value={hostels.filter((hostel) => hostelIds.includes(hostel.id))}
                onChange={(event, picked) => setHostelIds(picked.map((hostel) => hostel.id))}
                renderInput={(params) => <TextField {...params} label="Choose PGs" />}
              />
            )}
            {hostelIds && roles.includes('seeker') && <Alert severity="info">Guests do not belong to a PG yet, so they only get messages sent to all PGs.</Alert>}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' } }}>
              <TextField size="small" type="datetime-local" label="Start" helperText="Empty = straight away" value={form.startsAt} InputLabelProps={{ shrink: true }} onChange={(event) => setStart(event.target.value)} />
              <TextField size="small" type="number" label="Number of days" placeholder="No limit" helperText="1 = the start day only" value={days ?? ''} InputLabelProps={{ shrink: true }} inputProps={{ min: 1, max: MAX_DAYS }} onChange={(event) => setDays(event.target.value)} />
              <TextField size="small" type="datetime-local" label="End" helperText="Empty = until you stop it" value={form.endsAt} InputLabelProps={{ shrink: true }} onChange={(event) => set({ endsAt: event.target.value })} />
            </Box>
            <Box sx={twoUp}>
              <Choice
                label="How often"
                value={form.frequency}
                options={[{ value: 'once', label: 'Once for each person' }, { value: 'every_login', label: 'Every day, after login' }]}
                onChange={(frequency) => set({ frequency })}
              />
              {form.frequency === 'every_login' && (
                <TextField
                  size="small"
                  type="number"
                  label="Times per day"
                  placeholder="No limit"
                  helperText="The most one person sees it in a day. Empty = every login."
                  value={form.timesPerDay ?? ''}
                  InputLabelProps={{ shrink: true }}
                  inputProps={{ min: 1, max: MAX_TIMES }}
                  onChange={(event) => set({ timesPerDay: readTimes(event.target.value) })}
                />
              )}
            </Box>
            {editing && (
              <FormControlLabel
                control={<Switch checked={form.showAgain} onChange={(event) => set({ showAgain: event.target.checked })} />}
                label="Show it again to people who already closed it"
              />
            )}
          </Stack>
        </Section>

        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="outlined" disabled={saving || waitingForImage} onClick={() => save(false)}>
            {editing?.isActive ? 'Save and stop showing' : 'Save as draft'}
          </Button>
          <Button variant="contained" startIcon={<SendIcon />} disabled={saving || waitingForImage} onClick={() => save(true)}>
            {editing?.isActive ? 'Save changes' : 'Send to clients'}
          </Button>
        </Box>
      </Stack>

      <Card sx={{ position: { lg: 'sticky' }, top: 68 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1.5 }}>
          <Typography component="h2" fontWeight={700}>Preview</Typography>
          <Button size="small" variant="outlined" startIcon={<PlayArrowIcon />} onClick={() => setPlaying(true)}>Play full screen</Button>
        </Box>
        <PopupPoster popup={form} image={image} preview />
      </Card>
      {playing && <PopupDialog popup={form} image={image} onClose={() => setPlaying(false)} />}
    </Box>
  );
};

export default PopupEditor;
