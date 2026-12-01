import {beforeEach,it,expect} from 'vitest';
import {resetFakes,state} from './fakes';
import {STORE_ID} from '../lib/store-config';
import {workspaceAccess,requireWorkspaceAccess} from '../lib/workspace-access';
beforeEach(()=>{resetFakes();state.billing_config.find(c=>!c.livemode)!.enabled=true;});
it('allows a finite workspace trial and blocks functionality at expiry without removing ownership',async()=>{const owner=state.stores[0].owner_user_id;state.stores[0].workspace_trial_started_at=new Date().toISOString();expect((await workspaceAccess(STORE_ID)).allowed).toBe(true);state.stores[0].workspace_trial_started_at=new Date(Date.now()-15*86400000).toISOString();await expect(requireWorkspaceAccess(STORE_ID)).rejects.toMatchObject({status:402});expect(state.stores[0].owner_user_id).toBe(owner);});
it('fails closed when the trial timestamp is missing',async()=>{expect((await workspaceAccess(STORE_ID)).allowed).toBe(false);});
