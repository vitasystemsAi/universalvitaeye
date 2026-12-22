import { Avatar, Box, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import { brand } from '../../styles/theme';
import { getInitials } from '../../utils/constants';

const splitName = (name) => {
  const parts = String(name || '').trim().split(/\s+/);
  return { first: parts[0] || '', last: parts.slice(1).join(' ') };
};

const DemoRoleList = ({ people, currentRole, busy, onPick }) => (
  <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
    {people.map((person) => {
      const active = person.role === currentRole;
      const { first, last } = splitName(person.name);
      return (
        <Box component="li" key={person.role}>
          <Box
            component="button"
            type="button"
            disabled={busy === person.role}
            onClick={() => onPick(person)}
            aria-current={active ? 'true' : undefined}
            sx={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 1.25,
              px: 1.5,
              py: 1,
              border: 0,
              bgcolor: active ? 'rgba(119, 214, 38, 0.16)' : 'transparent',
              color: brand.ink,
              cursor: 'pointer',
              textAlign: 'left',
              font: 'inherit',
              borderRadius: '10px',
              '&:hover': { bgcolor: active ? 'rgba(119, 214, 38, 0.22)' : 'rgba(11, 29, 58, 0.05)' },
              '&:focus-visible': { outline: `2px solid ${brand.parrot}`, outlineOffset: 2 },
              '&:disabled': { cursor: 'wait', opacity: 0.7 },
            }}
          >
            <Avatar sx={{ width: 36, height: 36, bgcolor: brand.navy, color: brand.cream, fontSize: '0.8rem', fontWeight: 700 }}>
              {getInitials(first, last)}
            </Avatar>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700, fontSize: '0.92rem', lineHeight: 1.2 }}>{person.name}</Typography>
              <Typography sx={{ fontSize: '0.78rem', color: brand.greenText, fontWeight: 650 }}>{person.title}</Typography>
            </Box>
            {active && <CheckIcon sx={{ color: brand.greenText, fontSize: 18 }} />}
          </Box>
        </Box>
      );
    })}
  </Box>
);

export default DemoRoleList;
