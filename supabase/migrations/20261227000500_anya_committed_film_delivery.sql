begin;

create schema anya_delivery;
revoke all on schema anya_delivery from public, anon, authenticated, service_role;

create function anya_delivery.is_live(p_video uuid, p_generation uuid, p_reference text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.anya_work_video_refs ref
    join public.anya_work_published_posts post on post.operation_id = ref.operation_id
    join public.anya_work_publications operation
      on operation.id = post.operation_id and operation.post_id = post.post_id
    where ref.video_id = p_video::text
      and ref.reference = p_reference
      and ref.reference = 'anya-work:' || post.post_id::text || ':' || post.operation_id::text
      and ref.desired and ref.synced
      and operation.state = 'committed'
      and operation.action = 'publish'
      and exists (
        select 1
        from jsonb_array_elements(post.blocks) block
        where block->>'type' = 'video'
          and block->>'videoId' = ref.video_id
          and substring(block->>'playbackUrl', '^https?://[^/?#]+(/[^?#]*)$')
            = '/public/anya/' || p_video::text || '/' || p_generation::text || '/master.m3u8'
      )
  );
$$;

revoke all on function anya_delivery.is_live(uuid, uuid, text) from public, anon, authenticated, service_role;

commit;
